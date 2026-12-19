"use strict";
// Preload checks the current DOM, main checks visibility and the hide generation again.
function canRelease(doc){
    if(!doc.hidden||!doc.querySelector('main[data-idle-safe="true"]'))return false;
    if(doc.querySelector('[data-dirty="true"],[data-locked="true"],[data-idle-blocked="true"],dialog[open],[role="dialog"],.mini-window'))return false;
    const widget=doc.getElementById("zaiq-router-widget")?.shadowRoot;
    return !widget?.querySelector(".modal:not([hidden]),.panel:not([hidden])");
}

function manageTray(win,getMinutes,allowed,release,clock=globalThis){
    const ipc=win.webContents.ipc;
    let timer,epoch=0,waiting=false;
    function cancel(){
        clock.clearTimeout(timer);
        epoch++;
        waiting=false;
    }
    function safe(){
        return !win.isDestroyed()&&!win.isVisible()&&!win.webContents.isLoading()&&getMinutes()>0&&allowed();
    }
    function reply(_,token){
        if(!waiting||epoch!==token)return;
        cancel();
        if(safe())release();
    }
    function schedule(){
        cancel();
        const delay=getMinutes();
        if(!delay)return;
        const token=epoch;
        timer=clock.setTimeout(()=>{
            if(epoch!==token||!safe())return;
            waiting=true;
            win.webContents.send("tray:check",token);
        },delay*60000);
    }
    ipc.on("tray:idle",reply);
    win.on("hide",schedule);
    win.on("show",cancel);
    win.once("closed",()=>{cancel();ipc.removeListener("tray:idle",reply)});
}
module.exports={canRelease,manageTray};
