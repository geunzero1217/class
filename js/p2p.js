// 컴퓨터끼리 직접 파일 주고받기 (WebRTC 데이터 통로). 파일은 Firebase 를 거치지 않는다.
// Firebase 에는 처음 연결할 때 쓰는 짧은 신호만 잠깐 적는다: frtc/{lid}/{uid} = {offer:{n,sdp}, answer:{n,sdp}}
import { r, get, set, remove, onValue, onChildAdded, onChildChanged, iceServers } from './fb.js';

const PART = 32768, WINDOW = 8e6, ACK = 1e6;
export const MB = 1e6;
export const FILE_MAX = 100 * MB;        // 직접 주고받을 때 한 파일 크기
export const FALLBACK_MAX = 5 * MB;      // 직접 연결이 안 될 때 Firebase 를 거쳐 보낼 수 있는 크기
export const CHUNK = 600000;             // Firebase 를 거칠 때 한 조각 크기 (원본 기준)

export const fmtSize = (b) => (b >= 1e6 ? (b / 1e6).toFixed(1) + 'MB' : Math.max(1, Math.round(b / 1e3)) + 'KB');
export function toB64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
export function fromB64(s) { const b = atob(s || ''), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
/** 누르면 바로 실행되는 파일은 막는다 (선생님 컴퓨터 보호) */
const RUNNABLE = /\.(exe|com|bat|cmd|scr|pif|msi|msp|lnk|vbs|vbe|js|jse|wsf|wsh|ps1|psm1|hta|reg|jar|url|scf|cpl|dll|appx|msix|iso|img|vhd|vhdx)[.\s]*$/i;
export const isRunnable = (name) => RUNNABLE.test(String(name));

/** 메시지를 차례대로 꺼내 쓰는 통로 */
export class Wire {
  constructor(dc, pc) {
    this.dc = dc; this.pc = pc; this.q = []; this.acked = 0; this.closed = false; this.wake = [];
    dc.binaryType = 'arraybuffer'; dc.bufferedAmountLowThreshold = 1e6;
    const poke = () => { const w = this.wake; this.wake = []; w.forEach((f) => f()); };
    dc.onmessage = (e) => {
      if (typeof e.data === 'string') { let m; try { m = JSON.parse(e.data); } catch (_) { return; } if (m.k === 'ack') this.acked = m.n; else this.q.push(m); }
      else this.q.push(e.data);
      poke();
    };
    dc.onbufferedamountlow = poke;
    const end = () => { this.closed = true; poke(); };
    dc.onclose = end; dc.onerror = end;
    pc.addEventListener('connectionstatechange', () => { if (['failed', 'closed'].includes(pc.connectionState)) end(); });
  }
  send(o) { if (!this.closed) this.dc.send(JSON.stringify(o)); }
  tick(ms) { return new Promise((res, rej) => { const t = ms && setTimeout(() => rej(new Error('연결이 멈췄어요')), ms); this.wake.push(() => { clearTimeout(t); res(); }); }); }
  async next(ms = 0) {
    while (!this.q.length) { if (this.closed) throw new Error('연결이 끊겼어요'); await this.tick(ms); }
    return this.q.shift();
  }
  close() { this.closed = true; try { this.pc.close(); } catch (_) { /* */ } }
}
/** 파일 보내기: 받는 쪽이 저장한 만큼(ack)만 앞서 보내서 메모리가 넘치지 않게 함 */
export async function sendBlob(wire, blob, onProgress) {
  let sent = 0; wire.acked = 0;
  while (sent < blob.size) {
    while (sent - wire.acked > WINDOW || wire.dc.bufferedAmount > 4e6) {
      if (wire.closed) throw new Error('연결이 끊겼어요');
      if (wire.q.some((m) => m.k === 'no')) return;      // 받는 쪽이 거절 → 부른 쪽이 이유를 읽음
      await wire.tick(30000);
    }
    if (wire.closed) throw new Error('연결이 끊겼어요');
    const buf = await blob.slice(sent, sent + PART * 8).arrayBuffer();
    if (wire.closed) throw new Error('연결이 끊겼어요');
    for (let i = 0; i < buf.byteLength; i += PART) wire.dc.send(buf.slice(i, i + PART));
    sent += buf.byteLength; onProgress && onProgress(sent / blob.size);
  }
}
export async function recvBlob(wire, size, write, onProgress) {
  let got = 0, last = 0;
  while (got < size) {
    const m = await wire.next(30000);
    if (!(m instanceof ArrayBuffer)) throw new Error('파일을 받지 못했어요');
    if (got + m.byteLength > size) throw new Error('파일 크기가 맞지 않아요');
    await write(m); got += m.byteLength;
    if (got - last >= ACK || got === size) { last = got; wire.send({ k: 'ack', n: got }); }
    onProgress && onProgress(got / size);
  }
}

function gathered(pc, ms = 2500) {
  return new Promise((res) => {
    if (pc.iceGatheringState === 'complete') return res();
    const t = setTimeout(res, ms);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
  });
}
/** 학생 → 선생님 연결. 안 되면 오류 */
export async function openLink(lid, uid, ms = 12000) {
  const path = `frtc/${lid}/${uid}`, n = Date.now(), pc = new RTCPeerConnection({ iceServers });
  const dc = pc.createDataChannel('file'), wire = new Wire(dc, pc);
  let off = null, timer = null;
  try {
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    await set(r(path), { offer: { n, sdp: pc.localDescription.sdp } });
    await new Promise((res, rej) => {
      timer = setTimeout(() => rej(new Error('선생님 컴퓨터와 직접 연결하지 못했어요')), ms);
      dc.onopen = res;
      off = onValue(r(path + '/answer'), (s) => {
        const a = s.val();
        if (a && a.n === n && pc.signalingState === 'have-local-offer') pc.setRemoteDescription({ type: 'answer', sdp: a.sdp }).catch(rej);
      }, rej);
    });
    return wire;
  } catch (er) { wire.close(); throw er; }
  finally { clearTimeout(timer); if (off) off(); remove(r(path)).catch(() => {}); }
}
/** 선생님: 학생들의 연결을 기다림 */
export function serveLinks(lid, onWire) {
  const links = {}, seen = {};
  const handle = async (s) => {
    const uid = s.key, v = s.val() || {}, o = v.offer;
    if (!o || seen[uid] === o.n || (v.answer && v.answer.n === o.n)) return;
    seen[uid] = o.n;
    if (links[uid]) links[uid].close();
    const pc = links[uid] = new RTCPeerConnection({ iceServers });
    pc.ondatachannel = (e) => { const w = new Wire(e.channel, pc); onWire(uid, w); };
    pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'failed') pc.close(); });
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: o.sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      if (seen[uid] === o.n) await set(r(`frtc/${lid}/${uid}/answer`), { n: o.n, sdp: pc.localDescription.sdp });
    } catch (_) { pc.close(); }
  };
  onChildAdded(r('frtc/' + lid), handle); onChildChanged(r('frtc/' + lid), handle);
}
export { r, get, set, remove };
