"use strict";

// Serialize the whole read/modify/write operation, including any temporary file.
// A rejected operation must not prevent the next one from running.
class WriteQueue {
    pending = Promise.resolve();
    run(operation) {
        const result = this.pending.then(operation);
        this.pending = result.catch(() => {});
        return result;
    }
}
exports.WriteQueue = WriteQueue;
