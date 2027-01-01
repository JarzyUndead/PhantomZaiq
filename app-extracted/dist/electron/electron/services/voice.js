"use strict";

// Exclude real-time media before it enters the WinDivert queue. Match the
// *remote* port only: a local ephemeral port in this range is very common.
// The Auto preset also captures higher UDP ports outside the discovery list.
const otherPort = field =>
    `(udp.${field} < 19294 or (udp.${field} > 19344 and udp.${field} < 50000))`;
const otherRemote = `((outbound and ${otherPort("DstPort")}) or (inbound and ${otherPort("SrcPort")}))`;
// RTP and RTCP version 2 begin with binary 10. Discord also exchanges short
// UDP keepalives. IP discovery (00 01 00 46) and STUN start with binary 00.
const otherPayload = "(udp.PayloadLength < 8 or (udp.PayloadLength > 9 and (udp.Payload[0] < 128 or udp.Payload[0] >= 192)))";
const guard = `--wf-raw-filter=(not udp or ${otherRemote} or ${otherPayload})`;

function protectVoice(args) {
    if (!args.some(arg => arg.startsWith("--wf-udp-")) ||
        args.some(arg => arg.startsWith("--wf-raw-filter=") || arg.startsWith("--wf-raw="))) return args;
    const result = [guard];
    let voice = false, limited = false;
    for (const arg of args) {
        if (arg === "--new") voice = limited = false;
        if (arg === "--name=Discord Voice") voice = true;
        if (voice && arg.startsWith("--out-range=")) limited = true;
        // Keep discovery retries. Do not generate a burst of additional
        // packets on every periodic STUN check of an established call.
        if (voice && !limited && arg.startsWith("--payload=")) {
            result.push("--out-range=-n4");
            limited = true;
        }
        result.push(arg);
    }
    return result;
}

module.exports = { protectVoice };
