"use strict";
const https=require("node:https");
const fs=require("node:fs/promises");
const hosts=["example.com","www.microsoft.com"];
const reasons=["dns","tls","timeout","network"];
const intervals=[0,30,60,300];

// Use the system resolver and routes. Never record URLs, response bodies or addresses.
function probe(host,family=0,signal){
    const start=Date.now();
    return new Promise(resolve=>{
        const request=https.request({hostname:host,method:"HEAD",family,agent:false,
            signal:signal?AbortSignal.any([signal,AbortSignal.timeout(6000)]):AbortSignal.timeout(6000)},response=>{
            resolve({host,family,stage:"http",code:response.statusCode,ms:Date.now()-start});
            response.destroy();
        });
        request.once("error",e=>{
            const stage=/ENOTFOUND|EAI_AGAIN|ENODATA/.test(e.code)?"dns":
                /CERT|TLS|SSL/.test(e.code)?"tls":/ABORT_ERR|ETIMEDOUT/.test(e.code)?"timeout":"network";
            resolve({host,family,stage,code:null,ms:null});
        });
        request.end();
    });
}
const compareFamilies=()=>Promise.all(hosts.flatMap(host=>[4,6].map(family=>probe(host,family))));

class Outages {
    constructor(file,notify,log,check=probe){
        this.file=file;this.notify=notify;this.log=log;this.check=check;
        this.history=[];this.pending=null;this.current=null;this.last=null;
        this.mode="off";this.interval=0;this.write=Promise.resolve();
    }
    async load(){
        try{
            const rows=JSON.parse(await fs.readFile(this.file,"utf8"));
            if(!Array.isArray(rows))throw Error("Invalid history");
            for(const {start,end,reason,vpn,interrupted} of rows.slice(0,100)){
                if(Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&end>=start&&reasons.includes(reason))
                    this.history.push({start,end,reason,vpn:typeof vpn==="boolean"?vpn:null,interrupted:!!interrupted});
            }
        }catch(e){if(e.code!=="ENOENT")this.log("Не удалось прочитать журнал обрывов")}
    }
    status(){return {mode:this.mode,last:this.last,current:this.current,history:this.history}}
    persist(){
        const data=JSON.stringify(this.history);
        this.write=this.write.then(async()=>{
            await fs.writeFile(this.file+".tmp",data);
            await fs.rename(this.file+".tmp",this.file);
        }).catch(()=>this.log("Не удалось сохранить журнал обрывов"));
        return this.write;
    }
    finish(end,interrupted){
        if(this.current){
            this.history.unshift({...this.current,end:Math.max(end,this.current.start),interrupted});
            this.history.length=Math.min(100,this.history.length);
            this.persist();
        }
        this.pending=this.current=null;
    }
    set(interval,paused){
        if(!intervals.includes(interval))throw Error("Недопустимый интервал");
        const mode=!interval?"off":paused?"paused":"watching";
        if(mode===this.mode&&this.interval===interval)return;
        this.interval=interval;this.mode=mode;
        this.controller?.abort();clearTimeout(this.timer);
        this.finish(this.last?.at??Date.now(),true);
        this.last=null;
        this.notify(this.status());
        if(mode==="watching"){
            this.controller=new AbortController();
            this.poll(this.controller.signal);
        }
    }
    async poll(signal){
        try{
            const rows=await Promise.all(hosts.map(host=>this.check(host,0,signal)));
            if(!signal.aborted)this.record(rows,Date.now(),this.vpn);
        }catch(e){if(!signal.aborted)this.log("Ошибка проверки соединения")}
        if(!signal.aborted)this.timer=setTimeout(()=>this.poll(signal),this.interval*1000);
    }
    record(rows,at,vpn){
        if(this.last&&(at-this.last.at>this.interval*2000+12000||at<this.last.at))this.finish(this.last.at,true);
        const replies=rows.filter(r=>r.stage==="http").length;
        this.last={at,replies};
        if(replies)this.finish(at,false);
        else if(!this.current){
            if(this.pending){
                this.current=this.pending;
                this.pending=null;
            }else{
                const stage=rows[0].stage;
                this.pending={start:at,vpn,reason:rows.every(r=>r.stage===stage)?stage:"network"};
            }
        }
        this.notify(this.status());
    }
    async clear(){
        this.history=[];
        await this.persist();
        this.notify(this.status());
    }
}
module.exports={Outages,intervals,compareFamilies};
