"use strict";
const os=require("node:os");
const dns=require("node:dns/promises");
const net=require("node:net");

// Only retain whether an Amnezia interface has an address, never its address.
function detect(interfaces=os.networkInterfaces()){
    return Object.entries(interfaces).some(([name,rows])=>
        /^amnezia(?:[\s_-]*(?:vpn|wg))?(?:[\s_-]*\d+)?$/i.test(name) &&
        rows?.some(row=>!row.internal));
}

class ConnectionState {
    constructor(){
        this.active=null;
        this.until=0;
        this.events=[];
        this.enabled=true;
    }
    update(active,now=Date.now()){
        if(active===this.active)return;
        if(active===true)this.until=0;
        else if(this.active===true)this.until=now+60000;
        this.active=active;
        this.events.unshift({at:now,active});
        this.events.length=Math.min(40,this.events.length);
    }
    paused(now=Date.now()){
        return this.enabled&&(this.active!==false||now<this.until);
    }
    status(now=Date.now()){
        return {active:this.active,paused:this.paused(now),events:this.events};
    }
}

function classify(result){
    if(result.httpStatus>0)return "http";
    if(/ENOTFOUND|EAI_AGAIN|ENODATA|getaddrinfo/i.test(result.error||""))return "dns";
    if(result.status==="timeout")return "timeout";
    if(/CERT|SSL|TLS/i.test(result.error||""))return "tls";
    return "failed";
}

function connectTcp(host,port,timeoutMs){
    return new Promise(resolve=>{
        const socket=net.connect({host,port});
        let done=false;
        const finish=ok=>{if(done)return;done=true;socket.destroy();resolve(ok)};
        socket.setTimeout(timeoutMs,()=>finish(false));
        socket.once("connect",()=>finish(true));
        socket.once("error",()=>finish(false));
    });
}

// Distinguishes an unreachable IP (TCP cannot connect) from TLS/HTTP filtering.
async function tcpReachable(host,port=443,timeoutMs=2500){
    let addresses;
    try{addresses=await dns.lookup(host,{all:true,verbatim:true})}catch{return {reachable:false,dnsError:true,ips:[],open:[]}}
    const ips=[...new Set(addresses.map(row=>row.address).filter(Boolean))];
    if(!ips.length)return {reachable:false,dnsError:true,ips:[],open:[]};
    const checks=await Promise.all(ips.map(async ip=>({ip,ok:await connectTcp(ip,port,timeoutMs)})));
    const open=checks.filter(row=>row.ok).map(row=>row.ip);
    return {reachable:open.length>0,dnsError:false,ips,open};
}

async function checkSites(health,options={}){
    const tcp=options.tcpReachable??tcpReachable;
    const at=Date.now();
    const results=await Promise.all(["www.instagram.com","example.com","www.microsoft.com"].map(async host=>{
        const r=await health.checkSite(host,6000);
        let stage=classify(r);
        const result={host,stage,code:r.httpStatus,ms:r.latencyMs};
        if(stage==="timeout"||stage==="tls"||stage==="failed"){
            let reach=null;
            try{reach=await tcp(host,443,2500)}catch{/* keep stage */}
            if(reach&&!reach.dnsError&&reach.ips?.length){
                result.ip=reach.open?.[0]??reach.ips[0];
                if(!reach.reachable)stage="tcp";
            }
        }
        result.stage=stage;
        return result;
    }));
    return {at,results};
}
module.exports={detect,ConnectionState,classify,checkSites,tcpReachable};
