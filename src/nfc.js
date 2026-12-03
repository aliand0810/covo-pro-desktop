'use strict';
/* 📶 Lecteur NFC USB (ACR122U et autres lecteurs « carte à puce » PC/SC) — version Windows
   Le service carte à puce de Windows (winscard.dll) est lu par un petit programme PowerShell intégré :
   aucun module à compiler, aucun pilote supplémentaire. Chaque badge posé → numéro (UID) envoyé aux pages COVO. */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const CS = String.raw`
using System; using System.Runtime.InteropServices; using System.Text; using System.Threading; using System.Collections.Generic;
public static class CovoNfc {
    [DllImport("winscard.dll")] static extern int SCardEstablishContext(uint scope, IntPtr r1, IntPtr r2, out IntPtr ctx);
    [DllImport("winscard.dll")] static extern int SCardReleaseContext(IntPtr ctx);
    [DllImport("winscard.dll", EntryPoint = "SCardListReadersW", CharSet = CharSet.Unicode)] static extern int SCardListReaders(IntPtr ctx, string groups, char[] readers, ref uint len);
    [DllImport("winscard.dll", EntryPoint = "SCardConnectW", CharSet = CharSet.Unicode)] static extern int SCardConnect(IntPtr ctx, string reader, uint share, uint proto, out IntPtr card, out uint active);
    [DllImport("winscard.dll")] static extern int SCardDisconnect(IntPtr card, uint disp);
    [DllImport("winscard.dll")] static extern int SCardTransmit(IntPtr card, ref IoReq sendPci, byte[] send, int sendLen, IntPtr recvPci, byte[] recv, ref int recvLen);
    [StructLayout(LayoutKind.Sequential)] public struct IoReq { public uint proto; public uint len; }
    static void Out(string s) { Console.Out.WriteLine(s); Console.Out.Flush(); }
    static string Esc(string s) { return (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\""); }
    static List<string> Readers(IntPtr ctx) {
        var res = new List<string>(); uint len = 0;
        if (SCardListReaders(ctx, null, null, ref len) != 0 || len == 0) return res;
        var buf = new char[len]; if (SCardListReaders(ctx, null, buf, ref len) != 0) return res;
        foreach (var r in new string(buf, 0, (int)len).Split('\0')) if (r.Length > 0) res.Add(r);
        return res;
    }
    static byte[] Tx(IntPtr card, uint proto, byte[] apdu) {
        var pci = new IoReq { proto = proto, len = 8 }; var rb = new byte[64]; int rl = rb.Length;
        if (SCardTransmit(card, ref pci, apdu, apdu.Length, IntPtr.Zero, rb, ref rl) != 0) return null;
        var o = new byte[rl]; Array.Copy(rb, o, rl); return o;
    }
    public static void Run(bool beep) {
        IntPtr ctx = IntPtr.Zero; string lastReaders = null; var present = new Dictionary<string, string>();
        while (true) {
            try {
                if (ctx == IntPtr.Zero) { if (SCardEstablishContext(2, IntPtr.Zero, IntPtr.Zero, out ctx) != 0) { ctx = IntPtr.Zero; if (lastReaders != "") { lastReaders = ""; Out("{\"t\":\"readers\",\"list\":[]}"); } Thread.Sleep(2000); continue; } }
                var rs = Readers(ctx); var key = string.Join("|", rs);
                if (key != lastReaders) { lastReaders = key; var sb = new StringBuilder(); foreach (var r in rs) { if (sb.Length > 0) sb.Append(","); sb.Append("\"" + Esc(r) + "\""); } Out("{\"t\":\"readers\",\"list\":[" + sb + "]}"); }
                if (rs.Count == 0) { SCardReleaseContext(ctx); ctx = IntPtr.Zero; Thread.Sleep(1500); continue; }
                foreach (var r in rs) {
                    IntPtr card; uint proto;
                    int rc = SCardConnect(ctx, r, 2, 3, out card, out proto);            // partagé, T0|T1
                    if (rc != 0) { if (present.ContainsKey(r)) { present.Remove(r); Out("{\"t\":\"removed\",\"reader\":\"" + Esc(r) + "\"}"); } if ((uint)rc == 0x8010001D || (uint)rc == 0x8010001E) { SCardReleaseContext(ctx); ctx = IntPtr.Zero; break; } continue; }
                    try {
                        var resp = Tx(card, proto, new byte[] { 0xFF, 0xCA, 0x00, 0x00, 0x00 });   // numéro du badge (UID)
                        if (resp != null && resp.Length >= 3 && resp[resp.Length - 2] == 0x90 && resp[resp.Length - 1] == 0x00) {
                            var uid = BitConverter.ToString(resp, 0, resp.Length - 2).Replace("-", "");
                            string prev; present.TryGetValue(r, out prev);
                            if (prev != uid) {
                                present[r] = uid;
                                Tx(card, proto, beep ? new byte[] { 0xFF, 0x00, 0x52, 0xFF, 0x00 } : new byte[] { 0xFF, 0x00, 0x52, 0x00, 0x00 });   // ACR122U : bip au passage du badge
                                Out("{\"t\":\"uid\",\"uid\":\"" + uid + "\",\"reader\":\"" + Esc(r) + "\"}");
                            }
                        }
                    } finally { SCardDisconnect(card, 0); }
                }
            } catch (Exception ex) { Out("{\"t\":\"err\",\"m\":\"" + Esc(ex.Message) + "\"}"); if (ctx != IntPtr.Zero) { try { SCardReleaseContext(ctx); } catch { } ctx = IntPtr.Zero; } Thread.Sleep(2000); }
            Thread.Sleep(300);
        }
    }
}`;

function script(beep) {
    return '$ErrorActionPreference = "Stop"\r\n[Console]::OutputEncoding = [Text.Encoding]::UTF8\r\n'
        + 'try { Add-Type -TypeDefinition @"\r\n' + CS.replace(/\n/g, '\r\n') + '\r\n"@ -Language CSharp } catch { Write-Output (\'{"t":"err","m":"compile"}\'); exit 3 }\r\n'
        + '[CovoNfc]::Run($' + (beep ? 'true' : 'false') + ')\r\n';
}

function create({ dir, log, send, cfg }) {
    let proc = null, stopping = false, retry = 0, buf = '';
    const state = { available: process.platform === 'win32', running: false, readers: [], last: null, error: null, beep: cfg.beep !== false };
    function emit(m) { try { send(m); } catch (e) {} }
    function start() {
        if (!state.available || proc) return;
        const file = path.join(dir, 'covo-nfc.ps1');
        try { fs.writeFileSync(file, script(state.beep), 'utf8'); } catch (e) { state.error = 'écriture'; return; }
        try {
            proc = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', file], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        } catch (e) { proc = null; state.error = e.message; log && log('nfc spawn ' + e.message); return; }
        state.running = true; buf = '';
        proc.stdout.setEncoding('utf8');
        proc.stdout.on('data', (d) => {
            buf += d; let i;
            while ((i = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
                let m; try { m = JSON.parse(line.replace(/^﻿/, '')); } catch (e) { continue; }
                if (m.t === 'readers') { state.readers = m.list || []; state.error = null; retry = 0; emit({ t: 'state', state: pub() }); }
                else if (m.t === 'uid') { state.last = { uid: m.uid, at: Date.now() }; emit({ t: 'uid', uid: m.uid, reader: m.reader }); }
                else if (m.t === 'removed') emit({ t: 'removed', reader: m.reader });
                else if (m.t === 'err') { state.error = m.m; log && log('nfc ' + m.m); emit({ t: 'state', state: pub() }); }
            }
        });
        proc.stderr.on('data', (d) => { log && log('nfc stderr ' + String(d).slice(0, 300)); });
        const me = proc;
        proc.on('exit', (code) => {
            if (proc !== me) return;                                            // ancien processus (relancé entre-temps)
            proc = null; state.running = false; state.readers = []; emit({ t: 'state', state: pub() });
            if (stopping) return;
            retry++; setTimeout(start, Math.min(60000, 3000 * retry));          // relance automatique
        });
    }
    function stop() { stopping = true; const p = proc; proc = null; state.running = false; if (p) { try { p.kill(); } catch (e) {} } }
    function restart() { stop(); stopping = false; setTimeout(start, 400); }
    function pub() { return { available: state.available, running: state.running, readers: state.readers, error: state.error, beep: state.beep }; }
    function setBeep(b) { state.beep = !!b; restart(); return pub(); }
    return { start, stop, setBeep, state: pub };
}
module.exports = { create, script };
