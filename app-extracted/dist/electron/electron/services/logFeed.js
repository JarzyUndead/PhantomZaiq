"use strict";
const {IpcChannels} = require("../ipcChannels");

// ProcessManager owns the log. This is just a short-lived delivery queue for
// the current window, with no timer or IPC traffic when nobody reads the log.
class LogFeed {
    pending = [];
    attach(contents) {
        const detach = () => {
            if (this.target !== contents) return;
            this.target = null;
            this.reset();
        };
        contents.ipc.on(IpcChannels.logsWatch, (event, enabled) => {
            if (event.senderFrame !== contents.mainFrame) return;
            if (enabled === true) this.target = contents;
            else detach();
        });
        contents.on("did-navigate", detach);
        contents.on("render-process-gone", detach);
        contents.once("destroyed", detach);
    }
    reset() {
        clearTimeout(this.timer);
        this.timer = undefined;
        this.pending = [];
    }
    push(entry) {
        if (!this.target) return;
        this.pending.push(entry);
        if (this.pending.length >= 128) this.flush();
        else if (!this.timer) this.timer = setTimeout(() => this.flush(), 80);
    }
    flush() {
        const batch = this.pending;
        this.reset();
        if (batch.length && this.target && !this.target.isDestroyed())
            this.target.send(IpcChannels.logsEntryEvent, batch);
    }
}
module.exports = {LogFeed};
