/* CRM Tuyển sinh MBA — prototype vận hành hồ sơ, 1 cổng chung cho mọi brand (PSO MBA, Western MBA)
 * Workflow, vai trò và quyền theo "MBA Admissions CMS" (Sale · Academic · Operation · Admin),
 * cộng các quy tắc riêng của CRM: bổ sung giấy tờ qua link, SLA, đối chiếu bản gốc.
 * Mọi chuyển trạng thái đi qua setStatus(); quyền thao tác đi qua can().
 */
(function () {
  'use strict';
  const { TODAY, at, BRANDS, DEMO_PW, USERS, ROLE, ROLE_DESC, CONFIG, DOCS, FLAGS, R1_CHECKLIST, OFFER_REASONS, TASKS, FINAL, CLOSED, uid, makeApp } = window.CRM_DATA;
  const STORE = 'crm-mba-proto-v6';
  // Cấu hình Admin sửa được. DEFAULTS chụp lại giá trị gốc trong ems-data.js để "Khôi phục mặc định".
  const clone = o => JSON.parse(JSON.stringify(o));
  const DEFAULTS = clone({
    sla: CONFIG.sla, linkDays: CONFIG.linkDays, remindBeforeDays: CONFIG.remindBeforeDays,
    maxDocRevisions: CONFIG.maxDocRevisions, maxOfferRevisions: CONFIG.maxOfferRevisions,
    brands: Object.fromEntries(Object.entries(USERS).map(([k, u]) => [k, u.brands])), reasons: OFFER_REASONS,
  });
  function applyConfig(c) {
    c = c || DEFAULTS;
    Object.assign(CONFIG.sla, c.sla);
    ['linkDays', 'remindBeforeDays', 'maxDocRevisions', 'maxOfferRevisions'].forEach(k => { CONFIG[k] = c[k]; });
    Object.entries(c.brands).forEach(([k, v]) => { if (USERS[k]) USERS[k].brands = v.slice(); });
    Object.assign(OFFER_REASONS, c.reasons);
  }
  const SESSION = 'crm-wmba-session-v1';

  // ---------------------------------------------------------------- helpers
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const fD = iso => { if (!iso) return '—'; const d = new Date(iso); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
  const fT = iso => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const fDT = iso => iso ? `${fD(iso)} ${fT(iso)}` : '—';
  let CLOCK = null, ACTOR = null;   // dùng khi dựng dữ liệu mẫu
  const now = () => { if (CLOCK) return CLOCK; const d = new Date(TODAY), r = new Date(); d.setHours(r.getHours(), r.getMinutes(), r.getSeconds()); return d.toISOString(); };
  const addDays = (iso, n) => { const d = new Date(iso); d.setDate(d.getDate() + n); return d.toISOString(); };
  const startOf = iso => { const d = new Date(iso); d.setHours(0, 0, 0, 0); return d; };
  const calDays = (fromIso, toIso) => Math.round((startOf(toIso) - startOf(fromIso)) / 864e5);
  function workDays(fromIso) {
    const d = startOf(fromIso), end = startOf(TODAY.toISOString()); let n = 0;
    while (d < end) { d.setDate(d.getDate() + 1); const w = d.getDay(); if (w !== 0 && w !== 6) n++; }
    return n;
  }
  const uname = id => id === 'system' ? 'System' : id === 'applicant' ? 'Applicant' : (USERS[id] ? USERS[id].name : (id ? id : 'Unassigned'));
  const roleOf = id => USERS[id] ? USERS[id].role : id;
  const roleLabel = id => USERS[id] ? ROLE[USERS[id].role] : id === 'applicant' ? 'Applicant' : 'System';
  const kb = b => b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.round(b / 1e3) + ' KB';
  const docOf = c => DOCS.find(d => d.code === c);
  const byTimeDesc = list => list.slice().sort((x, y) => new Date(y.at) - new Date(x.at));
  const MAIL_NAME = { N01: 'Submission confirmation', N02: 'New application alert', N04: 'Document request', N05: 'Interview invitation', N07: 'Documents received confirmation', N09: 'Admission result', N14: 'Offer letter' };

  // ---------------------------------------------------------------- state
  let S = null;
  try { S = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { S = null; }
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) { /* bộ nhớ bị chặn: vẫn chạy được */ } };
  let sessionUser = null;
  try { sessionUser = localStorage.getItem(SESSION); } catch (e) { sessionUser = null; }
  if (sessionUser && !USERS[sessionUser]) sessionUser = null;
  const ui = { brand: '', view: '', task: '', intake: '', q: '', tab: 'overview', draft: {}, bell: false, login: { email: '', pw: '', err: '' } };

  const me = () => ACTOR || sessionUser;
  const role = () => roleOf(me());
  const find = code => S.apps.find(a => a.code === code);
  // Brand: mỗi tài khoản chỉ thấy và thao tác hồ sơ của brand được giao (Admin thấy tất cả)
  const brandOf = a => BRANDS[a.brand] || BRANDS.wmba;
  const myBrands = () => role() === 'admin' ? Object.keys(BRANDS) : (USERS[me()].brands || []);
  const inScope = a => myBrands().includes(a.brand);
  const scoped = () => S.apps.filter(inScope);
  const pool = () => scoped().filter(a => !ui.brand || a.brand === ui.brand);
  const mtag = a => `[${brandOf(a).name}]`;
  const brandChip = a => `<span class="chip ${brandOf(a).tone}">${esc(brandOf(a).name)}</span>`;

  // ---------------------------------------------------------------- status helpers
  const taskLabel = a => TASKS[a.task].label;
  const subLabel = a => a.sub && TASKS[a.task].subs ? TASKS[a.task].subs[a.sub] : '';
  const fullLabel = a => subLabel(a) ? `${taskLabel(a)} › ${subLabel(a)}` : taskLabel(a);
  const isClosed = a => CLOSED.includes(a.task);
  const openRev = a => a.revisions.filter(r => r.status === 'open').slice(-1)[0] || null;
  const revExpired = r => !!r && r.status === 'open' && new Date(r.expires) < new Date(now());
  const latestOffer = a => a.offers[a.offers.length - 1] || null;
  const roundNo = sub => ({ R1: 1, R2: 2, R3: 3 }[sub]);

  function slaKey(a) {
    switch (a.task) {
      case 'NEW': return 'NEW';
      case 'REVIEW': return a.sub === 'R2' ? (a.interview ? null : 'R2') : a.sub;
      case 'APPROVAL': case 'OFFER_GRANTED': case 'RESUB': return a.task;
      case 'REVISE': return a.sub === 'OFFER' ? 'REVISE_OFFER' : null;
      default: return null;
    }
  }
  function sla(a) {
    const days = workDays(a.since), k = slaKey(a), lim = k ? CONFIG.sla[k] : null;
    const st = lim == null ? 'none' : days > lim ? 'over' : days === lim ? 'due' : 'ok';
    return { days, lim, st };
  }
  const SLA_TXT = { over: 'SLA overdue', due: 'SLA due today', ok: 'SLA on track', none: 'No SLA at this status' };
  const ST_ICON = {
    'c-new': '<circle cx="8" cy="8" r="6"/>',
    'c-review': '<circle cx="8" cy="8" r="6"/><path d="M8 4a4 4 0 0 1 0 8z" fill="currentColor" stroke="none"/>',
    'c-applicant': '<circle cx="8" cy="8" r="6"/><path d="M8 5v3.2l2.2 1.4"/>',
    'c-resub': '<path d="M3 8a5 5 0 1 0 1.5-3.6"/><path d="M3.2 2.6v2.6h2.6"/>',
    'c-approval': '<path d="M4.5 2h7M4.5 14h7"/><path d="M5.2 2c0 3.2 2.8 3.8 2.8 6s-2.8 2.8-2.8 6M10.8 2c0 3.2-2.8 3.8-2.8 6s2.8 2.8 2.8 6"/>',
    'c-offer': '<circle cx="8" cy="8" r="7" fill="currentColor" stroke="none"/><path d="M5 8.3l2 2 4-4.3" stroke="#fff"/>',
    'c-rejected': '<circle cx="8" cy="8" r="7" fill="currentColor" stroke="none"/><path d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8" stroke="#fff"/>',
    'c-final': '<circle cx="8" cy="8" r="6"/><path d="M5 8h6"/>',
  };
  const stIcon = tone => `<svg class="sticon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ST_ICON[tone] || ''}</svg>`;
  const tchip = (tone, text) => `<span class="chip ${tone}">${stIcon(tone)}${text}</span>`;
  const chip = a => tchip(TASKS[a.task].tone, esc(TASKS[a.task].label));
  const slaCell = a => { const s = sla(a); return `<span class="sla ${s.st}" title="${s.lim == null ? SLA_TXT.none : `SLA ${s.lim} working days`}"><span>${s.st === 'over' ? '<span aria-hidden="true">⚠ </span>' : ''}${s.days} day${s.days === 1 ? '' : 's'}${s.lim != null ? ` / ${s.lim}` : ''}<span class="sr"> – ${SLA_TXT[s.st]}</span></span>${s.lim != null ? `<span class="bar" aria-hidden="true"><i style="width:${Math.min(100, Math.round(s.days / s.lim * 100)) || 4}%"></i></span>` : ''}</span>`; };
  function roundPills(a) {
    return `<span class="rps" role="img" aria-label="${[1, 2, 3].map(n => `Round ${n} ${rState(a, n).t}`).join(', ')}">${[1, 2, 3].map(n => { const s = rState(a, n); return `<span class="rp ${s.c}" aria-hidden="true" title="Round ${n}: ${s.t}">R${n}</span>`; }).join('')}</span>`;
  }
  function rState(a, n) {
    const last = a.rounds.filter(x => x.round === 'R' + n).slice(-1)[0];
    if (last && last.result === 'fail') return { c: 'fail', t: 'Fail' };
    if (last && last.result === 'pass') return { c: 'pass', t: 'Pass' };
    if ((a.task === 'REVIEW' && a.sub === 'R' + n) || (['REVISE', 'RESUB'].includes(a.task) && a.sub !== 'OFFER' && reviseOrigin(a) === 'R' + n)) return { c: 'act', t: 'In review' };
    return { c: '', t: 'Not reached' };
  }
  function reviseOrigin(a) { const r = a.revisions.slice(-1)[0]; return r ? r.origin : 'R1'; }

  const STEPS = [['NEW', 'New'], ['R1', 'Round 1', 'Form review'], ['R2', 'Round 2', 'Interview'], ['R3', 'Round 3', 'Document validation'], ['APPROVAL', 'Pending approval', 'Operation'], ['OFFER_GRANTED', 'Offer Granted'], ['OFFER_SENT', 'Offer Sent', 'Sale'], ['END', 'Outcome', 'Accepted / Rejected']];
  function stepIndex(a) {
    switch (a.task) {
      case 'NEW': return 0;
      case 'REVIEW': return roundNo(a.sub);
      case 'REVISE': return a.sub === 'OFFER' ? 6 : roundNo(reviseOrigin(a));
      case 'RESUB': return roundNo(reviseOrigin(a));
      case 'APPROVAL': return 4;
      case 'OFFER_GRANTED': return 5;
      case 'OFFER_SENT': case 'REVISION_REJECTED': return 6;
      case 'OFFER_ACCEPTED': case 'OFFER_REJECTED': return 7;
      case 'REJECTED': return a.sub === 'FINAL' || a.sub === 'ADMIN' ? 4 : roundNo(a.sub);
    }
    return 0;
  }

  // ---------------------------------------------------------------- workflow (thay đổi dữ liệu, không vẽ giao diện)
  const hist = (a, note, extra) => a.history.push(Object.assign({ at: now(), by: me(), note }, extra || {}));
  function setStatus(a, task, sub, note) {
    const from = fullLabel(a), ft = a.task;
    a.task = task; a.sub = sub || null; a.since = now();
    hist(a, note, { from, to: fullLabel(a), ft, tt: task, status: true });
  }
  const mail = (a, code, to, subject) => a.emails.push({ at: now(), code, to, subject });
  function notify(to, a, title, body) { S.notifs.push({ id: uid(), at: now(), to, code: a.code, title, body, read: false }); }
  const notifySale = (a, title, body) => { if (a.sale) notify({ user: a.sale }, a, title, body); };

  function receive(a) {
    a.submittedAt = now(); a.since = now();
    hist(a, 'Application received via the application form.', { to: 'New', status: true });
    mail(a, 'N01', a.email, `${mtag(a)} Application ${a.code} received`);
    mail(a, 'N02', 'Admission inbox', `New application ${a.code} – ${a.name}`);
    notify({ role: 'academic' }, a, 'New application', `${a.name} submitted a ${brandOf(a).name} application`);
  }
  function startReview(a) {
    a.reviewStarted = true; a.academic = me();
    setStatus(a, 'REVIEW', 'R1', 'Review started. Round 1: form review.');
    notifySale(a, 'Review started', `${a.name} · now in Round 1`);
  }
  function saveSchedule(a, iv) {
    const first = !a.interview;
    a.interview = Object.assign({ status: 'scheduled' }, iv);
    hist(a, `${first ? 'Scheduled' : 'Rescheduled'} interview ${fDT(iv.at)} · ${iv.who} · ${iv.mode === 'online' ? 'Online' : 'In person'}.`);
    mail(a, 'N05', a.email, `${mtag(a)} Interview ${first ? 'invitation' : 'rescheduled'} – ${fDT(iv.at)}`);
  }
  function recordRound(a, n, result, note) {
    a.rounds.push({ round: 'R' + n, result, note: note || '', by: me(), at: now() });
    if (n === 2 && a.interview) a.interview.status = 'done';
    if (result === 'fail') {
      a.rejection = { stage: `Failed Round ${n}`, reason: note, by: me(), at: now() };
      setStatus(a, 'REJECTED', 'R' + n, `Fail Round ${n}. ${note}`);
      mail(a, 'N09', a.email, `${mtag(a)} Admission result`);
      notifySale(a, 'Application rejected', `${a.name} · failed Round ${n}. Call the lead.`);
      return;
    }
    if (n < 3) {
      setStatus(a, 'REVIEW', 'R' + (n + 1), `Pass Round ${n}.${note ? ' ' + note : ''}`);
      notifySale(a, `Passed Round ${n}`, `${a.name} · now in Round ${n + 1}`);
      return;
    }
    setStatus(a, 'APPROVAL', null, `Pass Round 3. Passed all 3 rounds; Operation takes over for offer approval.${note ? ' ' + note : ''}`);
    notify({ role: 'operation' }, a, 'Application pending offer approval', `${a.name} passed all 3 rounds. Ready for offer approval.`);
    notifySale(a, 'Passed all 3 rounds', `${a.name} · call the lead: review passed, awaiting the university’s offer.`);
  }
  function requestDocs(a, items, msg, replacing) {
    const origin = replacing ? replacing.origin : a.sub;
    if (replacing) replacing.status = 'revoked';
    const r = { id: uid(), token: uid(), origin, items, msg, sentAt: now(), expires: addDays(now(), CONFIG.linkDays), status: 'open', by: me() };
    a.revisions.push(r);
    mail(a, 'N04', a.email, `${mtag(a)} Document request ${a.code}`);
    if (replacing) { hist(a, `Resent upload link: ${items.map(i => i.code).join(', ')}. Expires ${fD(r.expires)}.`); return r; }
    setStatus(a, 'REVISE', 'DOCS', `Requested documents ${items.map(i => i.code).join(', ')}.`);
    notifySale(a, 'Waiting for applicant documents', `${a.name} · ${items.map(i => i.code).join(', ')}`);
    return r;
  }
  function applicantSubmit(a, r, files) {
    const n = a.revisions.filter(x => x.status === 'done').length + 1;
    files.forEach(({ code, name, size }) => { a.docs[code] = a.docs[code] || []; a.docs[code].push({ name: `${a.code}_${code}_${a.docs[code].length + 1}.${(name.split('.').pop() || 'pdf').toLowerCase()}`, orig: name, size, src: `Resubmission ${n}` }); });
    a.newDocs = files.map(f => f.code);
    r.status = 'done'; r.doneAt = now();
    setStatus(a, 'RESUB', null, `Applicant submitted ${files.map(f => f.code).join(', ')} via upload link.`);
    mail(a, 'N07', a.email, `${mtag(a)} Additional documents received`);
    notify({ role: 'academic' }, a, 'Applicant submitted documents', `${a.name} · ${files.map(f => f.code).join(', ')}`);
    notifySale(a, 'Applicant submitted documents', `${a.name} · ${files.map(f => f.code).join(', ')}`);
  }
  function resumeReview(a) {
    const o = reviseOrigin(a);
    if (o === 'R3') a.newDocs.forEach(c => { a.checks[c] = ''; });
    setStatus(a, 'REVIEW', o, `Review resumed at ${TASKS.REVIEW.subs[o]}.`);
  }
  function grantOffer(a, { file, hb, intake, note }) {
    const v = a.offers.length + 1;
    a.offers.push({ v, file, hb: true, intake, note, by: me(), at: now() });
    setStatus(a, 'OFFER_GRANTED', null, `Operation granted offer. Uploaded offer letter v${v}.${note ? ' ' + note : ''}`);
    notifySale(a, 'Offer granted', `${a.name} · call the lead, email the offer, then mark it as sent.`);
  }
  function rejectFinal(a, note) {
    a.rejection = { stage: 'Rejected at offer approval', reason: note, by: me(), at: now() };
    setStatus(a, 'REJECTED', 'FINAL', `Operation rejected the application (university decision). ${note}`);
    mail(a, 'N09', a.email, `${mtag(a)} Admission result`);
    notifySale(a, 'Application rejected', `${a.name} · the university is not granting an offer. Call the lead.`);
  }
  function sendOffer(a) {
    const o = latestOffer(a); o.sentAt = now(); o.sentBy = me();
    mail(a, 'N14', a.email, `${mtag(a)} Offer letter – ${a.code} (offer v${o.v})`);
    setStatus(a, 'OFFER_SENT', null, `Offer v${o.v} emailed to the applicant.`);
  }
  function acceptOffer(a, note) {
    a.outcome = { type: 'accepted', note, by: me(), at: now() };
    setStatus(a, 'OFFER_ACCEPTED', null, `Applicant accepted the offer. Application closed.${note ? ' ' + note : ''}`);
    notify({ role: 'operation' }, a, 'Applicant accepted offer', a.name);
    notify({ role: 'academic' }, a, 'Applicant accepted offer', a.name);
  }
  function rejectOffer(a, reason, note) {
    a.outcome = { type: 'rejected', reason, note, by: me(), at: now() };
    setStatus(a, 'OFFER_REJECTED', reason, `Applicant rejected the offer: ${OFFER_REASONS[reason]}. Application closed.${note ? ' ' + note : ''}`);
    notify({ role: 'operation' }, a, 'Applicant rejected offer', `${a.name} · ${OFFER_REASONS[reason]}`);
    notify({ role: 'academic' }, a, 'Applicant rejected offer', `${a.name} · ${OFFER_REASONS[reason]}`);
  }
  function requestOfferRevise(a, note, proof) {
    a.offerRevise = { note, proof: proof || null, by: me(), at: now(), decision: null };
    a.offerReviseCount = (a.offerReviseCount || 0) + 1;
    setStatus(a, 'REVISE', 'OFFER', `Offer revision requested: ${note}`);
    notify({ role: 'operation' }, a, 'Offer revision requested: your decision needed', `${a.name} · ${note}`);
    notify({ role: 'academic' }, a, 'Offer revision requested (FYI)', `${a.name} · ${note}`);
  }
  function decideRevise(a, approve, note, file) {
    a.offerRevise.decision = { type: approve ? 'approved' : 'declined', note, by: me(), at: now() };
    if (approve) {
      const prev = latestOffer(a), v = a.offers.length + 1;
      a.offers.push({ v, file, hb: true, intake: prev ? prev.intake : a.intake, note, by: me(), at: now() });
      setStatus(a, 'OFFER_GRANTED', null, `Offer revision approved. Uploaded offer letter v${v}.${note ? ' ' + note : ''}`);
      notifySale(a, 'Offer revision approved', `${a.name} · email the new offer and mark it as sent.`);
      notify({ role: 'academic' }, a, 'Offer revision approved (FYI)', `${a.name} · granted offer v${v}`);
    } else {
      setStatus(a, 'REVISION_REJECTED', null, `Offer revision declined, original offer stands.${note ? ' ' + note : ''}`);
      notifySale(a, 'Offer revision declined', `${a.name} · original offer stands. Call the lead for a final answer.`);
      notify({ role: 'academic' }, a, 'Offer revision declined (FYI)', `${a.name} · original offer stands`);
    }
  }
  function overrideStatus(a, task, sub, note) {
    a.reviewStarted = task !== 'NEW';
    // Trạng thái sau duyệt cần có offer: Admin đặt thẳng thì tạo bản ghi offer tạm để màn hình không thiếu dữ liệu
    const needOffer = ['OFFER_GRANTED', 'OFFER_SENT', 'REVISE', 'REVISION_REJECTED', 'OFFER_ACCEPTED', 'OFFER_REJECTED'].includes(task) && !(task === 'REVISE' && sub !== 'OFFER');
    if (needOffer && !a.offers.length) a.offers.push({ v: 1, file: { name: `${a.code}_Offer_v1.pdf`, size: 240000 }, hb: true, intake: a.intake === 'other' ? '2027-10' : a.intake, note: '(Status set by Admin, no real offer letter yet)', by: me(), at: now() });
    if (needOffer && task !== 'OFFER_GRANTED') { const o = latestOffer(a); if (!o.sentAt) { o.sentAt = now(); o.sentBy = me(); } }
    if (task === 'REJECTED') a.rejection = { stage: 'Set by Admin', reason: note, by: me(), at: now() };
    if (task === 'REVISE' && sub === 'OFFER' && !a.offerRevise) a.offerRevise = { note: note || '(Set by Admin)', by: me(), at: now(), decision: null };
    setStatus(a, task, sub, `Admin changed status.${note ? ' ' + note : ''}`);
  }
  function assignSale(a, id) { a.sale = id || null; hist(a, `Assigned Sale set: ${id ? uname(id) : 'Unassigned'}.`); if (id && id !== me()) notify({ user: id }, a, 'You were assigned an application', `${a.name} · ${TASKS[a.task].label}`); }

  // ---------------------------------------------------------------- dữ liệu mẫu (dựng bằng chính các hàm workflow)
  function seed() {
    S = { apps: [], notifs: [] };
    const as = (who, day, h, m, fn) => { CLOCK = at(day, h, m); ACTOR = who; try { fn(); } finally { ACTOR = null; } };
    const offerFile = a => ({ name: `${a.code}_Offer_v${a.offers.length + 1}.pdf`, size: 230000 + (a.n * 9173) % 90000 });
    const allOk = a => { DOCS.forEach(d => { if (d.required && (a.docs[d.code] || []).length) a.checks[d.code] = 'ok'; }); ['U03', 'U04'].forEach(c => { a.originals[c] = { at: now(), method: 'At the interview', by: me(), match: true }; }); };
    const iv = (day, h, mode) => ({ at: at(day, h, 0), dur: 45, mode, place: mode === 'online' ? 'https://meet.google.com/abc-defg-hij' : 'PSO Campus, 12 Đinh Tiên Hoàng, Q.1 – Room 402', who: 'Dr. Minh Le' });
    const mk = (n, name, email, intake, sale, flags, subDay, extra) => { const a = makeApp(Object.assign({ n, name, email, intake, sale, flags }, extra || {})); S.apps.push(a); as('system', subDay, 10, 15 + n % 40, () => receive(a)); return a; };
    // Xét đủ 3 vòng: bắt đầu ngày d, qua Round 3 ngày d+4
    const review = (a, d) => {
      as('minh', d, 10, 0, () => startReview(a));
      as('minh', d + 1, 11, 0, () => recordRound(a, 1, 'pass', ''));
      as('minh', d + 1, 15, 0, () => saveSchedule(a, iv(d + 3, 10, 'online')));
      as('minh', d + 3, 11, 0, () => recordRound(a, 2, 'pass', 'Good interview, clear motivation to study.'));
      as('minh', d + 4, 10, 0, () => { allOk(a); recordRound(a, 3, 'pass', 'Documents valid, originals checked.'); });
    };
    const grant = (a, day, hb) => as('thao', day, 14, 0, () => grantOffer(a, { file: offerFile(a), hb, intake: a.intake === 'other' ? '2027-10' : a.intake, note: '' }));

    const bao = mk(1, 'Trần Quốc Bảo', 'bao.tranquoc@gmail.com', '2027-01', 'linh', 'ooooo', -27);
    review(bao, -26); grant(bao, -20, true); as('linh', -2, 10, 0, () => sendOffer(bao));
    const anh = mk(2, 'Lê Thị Minh Anh', 'minhanh.le@outlook.com', '2027-01', 'linh', 'oooor', -24); review(anh, -5);
    const huyP = mk(3, 'Phạm Gia Huy', 'giahuy.pham@gmail.com', '2027-01', 'huy', 'ororo', -22); review(huyP, -10);
    const van = mk(4, 'Ngô Thanh Vân', 'van.ngothanh@gmail.com', '2027-01', 'linh', 'nnnoo', -21); review(van, -18);
    as('thao', 0, 8, 40, () => grantOffer(van, { file: offerFile(van), hb: true, intake: '2027-01', note: '' }));

    const phuoc = mk(5, 'Đặng Hữu Phước', 'phuoc.dang@yahoo.com', '2027-04', 'huy', 'ooooo', -19);
    as('minh', -8, 10, 0, () => startReview(phuoc)); as('minh', -7, 11, 0, () => recordRound(phuoc, 1, 'pass', ''));
    as('minh', -7, 15, 0, () => saveSchedule(phuoc, iv(-4, 9, 'offline'))); as('minh', -4, 11, 0, () => recordRound(phuoc, 2, 'pass', 'Meets leadership criteria.'));
    Object.assign(phuoc.checks, { U01: 'ok', U02: 'ok', U03: 'ok', U04: 'ok', U05: 'ok', U06: 'bad', U08: 'ok' });
    phuoc.checkNotes = { U06: 'The confirmation letter has no company stamp and does not state the time in the position.' };
    phuoc.originals.U03 = { at: at(-4, 9, 50), method: 'At the interview', by: 'minh', match: true };

    const linhB = mk(6, 'Bùi Khánh Linh', 'khanhlinh.bui@gmail.com', '2027-04', 'linh', 'ooroo', -15);
    as('minh', -6, 10, 0, () => startReview(linhB)); as('minh', -4, 11, 0, () => recordRound(linhB, 1, 'pass', ''));
    as('minh', -3, 15, 0, () => saveSchedule(linhB, iv(1, 18, 'online')));
    const thinh = mk(7, 'Hồ Đức Thịnh', 'thinh.hoduc@gmail.com', '2027-04', 'linh', 'ooooo', -16);
    as('minh', -9, 10, 0, () => startReview(thinh)); as('minh', -6, 11, 0, () => recordRound(thinh, 1, 'pass', 'Clear management experience.'));
    const han = mk(8, 'Vũ Ngọc Hân', 'ngochan.vu@gmail.com', '2027-04', 'huy', 'rnooo', -10); as('minh', -3, 10, 0, () => startReview(han));
    const truong = mk(9, 'Mai Xuân Trường', 'truong.maixuan@gmail.com', '2027-07', 'linh', 'orrro', -6); as('minh', -4, 10, 0, () => startReview(truong));

    const duyen = mk(10, 'Châu Mỹ Duyên', 'myduyen.chau@gmail.com', '2027-07', 'huy', 'ooonr', -12, { noEnglish: true });
    as('minh', -11, 10, 0, () => startReview(duyen)); as('minh', -10, 11, 0, () => recordRound(duyen, 1, 'pass', ''));
    as('minh', -10, 15, 0, () => saveSchedule(duyen, iv(-7, 10, 'online'))); as('minh', -7, 11, 0, () => recordRound(duyen, 2, 'pass', ''));
    Object.assign(duyen.checks, { U01: 'ok', U02: 'ok', U03: 'ok', U04: 'ok', U05: 'missing', U06: 'ok', U08: 'ok' });
    as('minh', -5, 15, 0, () => requestDocs(duyen, [{ code: 'U05', reason: 'Please submit your English certificate. It is required before the offer review.' }], 'You stated you plan to take the IELTS on 15/12/2026. Please submit the certificate once you have the result.'));

    const dat = mk(11, 'Lý Thành Đạt', 'thanhdat.ly@gmail.com', '2027-07', 'linh', 'ooooo', -18);
    as('minh', -15, 10, 0, () => startReview(dat)); as('minh', -14, 11, 0, () => recordRound(dat, 1, 'pass', ''));
    as('minh', -14, 15, 0, () => saveSchedule(dat, iv(-11, 10, 'offline'))); as('minh', -11, 11, 0, () => recordRound(dat, 2, 'pass', ''));
    Object.assign(dat.checks, { U01: 'ok', U02: 'ok', U03: 'ok', U04: 'ok', U05: 'ok', U06: 'bad', U08: 'ok' });
    ['U03', 'U04'].forEach(c => { dat.originals[c] = { at: at(-11, 10, 50), method: 'At the interview', by: 'minh', match: true }; });
    let rDat; as('minh', -3, 10, 0, () => { rDat = requestDocs(dat, [{ code: 'U06', reason: 'File is blurry; the job title is unreadable.' }], ''); });
    as('applicant', 0, 8, 15, () => applicantSubmit(dat, rDat, [{ code: 'U06', name: 'new-hr-confirmation.pdf', size: 420000 }]));

    mk(12, 'Nguyễn Hoàng Phúc', 'phuc.nguyenhoang@gmail.com', '2027-10', 'linh', 'ooooo', 0);
    mk(13, 'Đinh Bảo Ngọc', 'baongoc.dinh@gmail.com', 'other', null, 'nnnon', -4);

    const qminh = mk(14, 'Tạ Quang Minh', 'quangminh.ta@gmail.com', '2027-01', 'linh', 'ronoo', -25);
    as('minh', -24, 10, 0, () => startReview(qminh)); as('minh', -23, 11, 0, () => recordRound(qminh, 1, 'pass', ''));
    as('minh', -23, 15, 0, () => saveSchedule(qminh, iv(-20, 10, 'online')));
    as('minh', -20, 11, 0, () => recordRound(qminh, 2, 'fail', 'Not enough substantive management experience; motivation unclear.'));

    const thao = mk(15, 'Hà Phương Thảo', 'phuongthao.ha@gmail.com', '2027-04', 'huy', 'ooroo', -20);
    as('minh', -18, 10, 0, () => startReview(thao));
    as('minh', -9, 14, 0, () => requestDocs(thao, [{ code: 'U04', reason: 'Transcript is missing page 2.' }, { code: 'U06', reason: 'A confirmation letter stating the time as Leader is required.' }], ''));

    const phuc = mk(16, 'Trương Gia Phúc', 'phuc.truong@gmail.com', '2027-01', 'huy', 'ooooo', -30);
    review(phuc, -29); grant(phuc, -24, false); as('huy', -23, 10, 0, () => sendOffer(phuc));
    as('huy', -2, 11, 0, () => requestOfferRevise(phuc, 'Applicant has a competing offer from another university and wants a scholarship review.', { name: 'competing-offer.png', size: 310000 }));
    const pmai = mk(17, 'Ngô Phương Mai', 'mai.ngo@gmail.com', '2027-01', 'huy', 'ooroo', -32);
    review(pmai, -31); grant(pmai, -26, false); as('huy', -25, 10, 0, () => sendOffer(pmai));
    as('huy', -12, 10, 0, () => requestOfferRevise(pmai, 'Applicant asks for a higher scholarship.', null));
    as('thao', -10, 15, 0, () => decideRevise(pmai, false, 'The university keeps the original scholarship level.', null));
    const tha = mk(18, 'Hoàng Thu Hà', 'ha.hoang@gmail.com', '2027-01', 'linh', 'ooooo', -34);
    review(tha, -33); grant(tha, -28, true); as('linh', -27, 10, 0, () => sendOffer(tha)); as('linh', -24, 10, 0, () => acceptOffer(tha, ''));
    const quan = mk(19, 'Đỗ Hải Quân', 'quan.do@gmail.com', '2027-01', 'linh', 'ooooo', -36);
    review(quan, -35); grant(quan, -30, false); as('linh', -29, 10, 0, () => sendOffer(quan)); as('linh', -20, 10, 0, () => rejectOffer(quan, 'COMPETITOR', 'Chose another university’s programme.'));
    const hung = mk(20, 'Võ Gia Hưng', 'hung.vo@gmail.com', '2027-04', 'huy', 'nnnon', -28);
    review(hung, -27); as('thao', -21, 15, 0, () => rejectFinal(hung, 'The university is not granting an offer this round: management experience does not meet requirements.'));

    // PSO MBA: cùng workflow, mã hồ sơ PMBA, Sale riêng (Mai Ho) và Sale làm chung 2 brand (Linh Tran)
    const P = { brand: 'pso' };
    mk(1, 'Nguyễn Thu Trang', 'thutrang.nguyen@gmail.com', '2027-04', 'mai', 'ooooo', -1, P);
    const pViet = mk(2, 'Lâm Quốc Việt', 'viet.lamquoc@gmail.com', '2027-04', 'mai', 'oroor', -7, P); as('minh', -3, 10, 0, () => startReview(pViet));
    const pChau = mk(3, 'Phan Minh Châu', 'minhchau.phan@gmail.com', '2027-04', 'linh', 'ooroo', -12, P);
    as('minh', -8, 10, 0, () => startReview(pChau)); as('minh', -6, 11, 0, () => recordRound(pChau, 1, 'pass', ''));
    as('minh', -5, 15, 0, () => saveSchedule(pChau, iv(2, 9, 'offline')));
    const pTuan = mk(4, 'Kiều Anh Tuấn', 'anhtuan.kieu@gmail.com', '2027-01', 'mai', 'ooooo', -14, P); review(pTuan, -6);
    const pYen = mk(5, 'Đoàn Thị Yến', 'yen.doan@gmail.com', '2027-01', 'mai', 'ooooo', -28, P);
    review(pYen, -27); grant(pYen, -21, true); as('mai', -3, 10, 0, () => sendOffer(pYen));
    const pLong = mk(6, 'Trịnh Bảo Long', 'baolong.trinh@gmail.com', '2027-01', 'linh', 'ooooo', -33, P);
    review(pLong, -32); grant(pLong, -26, false); as('linh', -25, 10, 0, () => sendOffer(pLong)); as('linh', -19, 10, 0, () => acceptOffer(pLong, ''));
    const pNam = mk(7, 'Lưu Hải Nam', 'hainam.luu@gmail.com', '2027-04', 'mai', 'nnnon', -11, P);
    as('minh', -9, 10, 0, () => startReview(pNam)); as('minh', -8, 11, 0, () => recordRound(pNam, 1, 'fail', 'No bachelor’s degree, only a college diploma.'));

    // MBA Talent: Sale Huy Nguyen (làm chung Western MBA) và Linh Tran không được giao brand này
    const T = { brand: 'talent' };
    mk(1, 'Phạm Ngọc Diệp', 'ngocdiep.pham@gmail.com', '2027-04', 'huy', 'oooro', -2, T);
    const tKhoa = mk(2, 'Trần Đăng Khoa', 'dangkhoa.tran@gmail.com', '2027-04', 'huy', 'ooooo', -9, T);
    as('minh', -6, 10, 0, () => startReview(tKhoa)); as('minh', -5, 11, 0, () => recordRound(tKhoa, 1, 'pass', ''));
    const tLan = mk(3, 'Võ Hoàng Lan', 'hoanglan.vo@gmail.com', '2027-01', 'huy', 'ooooo', -16, T); review(tLan, -9);
    const tSon = mk(4, 'Nguyễn Thái Sơn', 'thaison.nguyen@gmail.com', '2027-01', 'huy', 'ooooo', -26, T);
    review(tSon, -25); grant(tSon, -19, true); as('huy', -18, 10, 0, () => sendOffer(tSon)); as('huy', -12, 10, 0, () => acceptOffer(tSon, ''));
    mk(5, 'Lê Bảo Châu', 'baochau.le@gmail.com', '2027-07', null, 'rnooo', -1, T);

    CLOCK = null;
    S.notifs.forEach(n => { if (calDays(n.at, TODAY.toISOString()) > 2) n.read = true; });
    return S;
  }
  if (!S || !S.apps || !S.notifs) { seed(); }
  applyConfig(S.config);
  save();

  // ---------------------------------------------------------------- quyền (theo CMS)
  function can(a) {
    if (!inScope(a)) return {};
    const r = role(), ad = r === 'admin', mine = a.sale === me(), sale = r === 'sale' && mine;
    const st = a.task, lock = FINAL.includes(st);
    const rev = openRev(a);
    return {
      start: (ad || r === 'academic') && st === 'NEW',
      round: (ad || r === 'academic') && st === 'REVIEW',
      docs: (ad || r === 'academic') && st === 'REVIEW' && (a.sub === 'R1' || a.sub === 'R3') && a.revisions.length < CONFIG.maxDocRevisions,
      docsManage: (ad || r === 'academic') && ((st === 'REVISE' && a.sub === 'DOCS') || st === 'RESUB'),
      approve: (ad || r === 'operation') && st === 'APPROVAL',
      send: (ad || sale) && st === 'OFFER_GRANTED',
      outcome: (ad || sale) && (st === 'OFFER_SENT' || st === 'REVISION_REJECTED'),
      revise: (ad || sale) && st === 'OFFER_SENT' && (ad || !(a.offerReviseCount >= CONFIG.maxOfferRevisions)),
      decideRevise: (ad || r === 'operation') && st === 'REVISE' && a.sub === 'OFFER',
      override: ad,
      note: ad || (r !== 'sale' && !lock),
      assign: ad || (r !== 'sale' && !lock),
      p08: ad || r === 'academic',
      download: ad || (r !== 'sale' && a.reviewStarted) || (sale && a.reviewStarted),
      expired: revExpired(rev),
    };
  }
  function needsAction(a) {
    const r = role();
    if (!inScope(a)) return false;
    if (r === 'admin') return false;
    if (r === 'sale') return a.sale === me() && ['OFFER_GRANTED', 'OFFER_SENT', 'REVISION_REJECTED'].includes(a.task);
    if (r === 'academic') return ['NEW', 'REVIEW', 'RESUB'].includes(a.task) || (a.task === 'REVISE' && a.sub === 'DOCS' && revExpired(openRev(a)));
    if (r === 'operation') return a.task === 'APPROVAL' || (a.task === 'REVISE' && a.sub === 'OFFER');
    return false;
  }
  const myNotifs = () => S.notifs.filter(n => n.to.role ? n.to.role === role() && (!find(n.code) || inScope(find(n.code))) : n.to.user === me()).sort((x, y) => new Date(y.at) - new Date(x.at));

  // ---------------------------------------------------------------- toast, modal, confirm
  let toastT;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600); }
  function modal({ title, body, ok = 'Save', okClass = 'primary', wide = false, onOk, onOpen, cancel = 'Cancel' }) {
    const root = $('#modal-root');
    const opener = document.activeElement;
    root.innerHTML = `<div class="modal-bg"><div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="mh">
      <div class="modal-h"><h2 id="mh">${title}</h2><span class="spacer"></span><button class="btn ghost sm" data-m="x" aria-label="Close">✕</button></div>
      <div class="modal-b">${body}</div>
      <div class="modal-f"><p class="err" id="m-err" role="alert"></p>${cancel ? `<button class="btn" data-m="x">${cancel}</button>` : ''}${onOk ? `<button class="btn ${okClass}" data-m="ok">${ok}</button>` : ''}</div>
    </div></div>`;
    const m = $('.modal', root);
    const close = () => {
      root.innerHTML = ''; document.removeEventListener('keydown', onKey);
      const back = opener && opener.isConnected ? opener : null;
      (back || $('#main') || document.body).focus();
    };
    const onKey = e => {
      if (e.key === 'Escape') { close(); return; }
      if (e.key !== 'Tab') return;
      const f = $$('button, [href], input, select, textarea', m).filter(x => !x.disabled && x.offsetParent !== null);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    };
    document.addEventListener('keydown', onKey);
    root.onclick = e => {
      const b = e.target.closest('[data-m]');
      if (e.target.classList.contains('modal-bg') || (b && b.dataset.m === 'x')) return close();
      if (b && b.dataset.m === 'ok') {
        const err = onOk(m);
        if (typeof err === 'string') { $('#m-err', m).textContent = err; return; }
        close(); save(); render();
        ($('.panel .btn.primary') || $('#main')).focus();
      }
    };
    if (onOpen) onOpen(m);
    const first = $('input:not([type=hidden]), select, textarea', m) || $('[data-m="ok"]', m) || $('[data-m]', m);
    if (first) first.focus();
  }
  const confirmBox = (title, text, label, fn, danger) => modal({ title, body: `<p>${text}</p>`, ok: label, okClass: danger ? 'danger' : 'primary', onOk: () => { fn(); } });
  const val = (m, sel) => { const el = $(sel, m); return el ? el.value.trim() : ''; };

  // ---------------------------------------------------------------- routing
  const route = () => (location.hash.replace(/^#\/?/, '') || 'list').split('/');
  window.addEventListener('hashchange', () => { ui.tab = 'overview'; ui.bell = false; ui.menu = false; render(); window.scrollTo(0, 0); const m = $('#main'); if (m) m.focus({ preventScroll: true }); });

  function render() {
    const [r, arg] = route();
    if (r === 'revise') { $('#app').innerHTML = applicantPage(arg); document.title = 'Document request'; return; }
    if (!sessionUser) { $('#app').innerHTML = loginPage(); document.title = 'Log in – MBA Admissions CRM'; return; }
    if (!ui.view) ui.view = role() === 'admin' ? 'all' : 'queue';
    const fa = r === 'app' ? find(arg) : null;
    const body = r === 'app' ? (fa && inScope(fa) ? detailPage(fa) : noAccessPage()) : r === 'calendar' ? calendarPage() : r === 'workflow' ? workflowPage() : r === 'config' && role() === 'admin' ? configPage() : listPage();
    $('#app').innerHTML = shell(r, body, arg);
    bindTable();
    document.title = (fa && inScope(fa) ? `${arg} · ${fa.name}` : { calendar: 'Interview calendar', workflow: 'Workflow & rules', config: 'Settings' }[r] || 'Applications') + ' – MBA Admissions CRM';
  }

  const noAccessPage = () => `<div class="card"><div class="card-b stack"><h1>Can’t open this application</h1><p>The application doesn’t exist, or it belongs to a brand your account hasn’t been assigned. Contact an Admin if you need access.</p><div><a class="btn" href="#/list">Back to applications</a></div></div></div>`;

  // Bảng cuộn ngang: giữ vị trí cuộn, bóng ở cột ghim và mép phải khi còn nội dung
  function bindTable() {
    const t = $('.tbl'); if (!t) return;
    const wrap = t.parentElement;
    const tbl = $('table', t), c1 = $('th', tbl);
    if (c1) tbl.style.setProperty('--c1w', `${c1.getBoundingClientRect().width}px`);
    const upd = () => { wrap.classList.toggle('scrolled', t.scrollLeft > 0); wrap.classList.toggle('more', t.scrollLeft + t.clientWidth < t.scrollWidth - 1); ui.tblX = t.scrollLeft; };
    t.scrollLeft = ui.tblX || 0;
    t.addEventListener('scroll', upd, { passive: true });
    upd();
  }
  window.addEventListener('resize', () => { const t = $('.tbl'); if (!t) return; const tbl = $('table', t), c1 = $('th', tbl); if (c1) tbl.style.setProperty('--c1w', `${c1.getBoundingClientRect().width}px`); t.dispatchEvent(new Event('scroll')); });

  // ---------------------------------------------------------------- đăng nhập
  function loginPage() {
    const L = ui.login;
    return `<div class="lgn">
      <section class="lgn-side" aria-label="Introduction">
        <div class="lgn-brand"><span class="logo" aria-hidden="true">CRM</span><span><b>MBA Admissions</b><small>${Object.values(BRANDS).map(b => esc(b.name)).join(' · ')}</small></span></div>
        <div><h1>Review every application in one place.</h1><p>Sale, Academic, Operation and Admin only do the work their role allows.</p></div>
        <p class="small">Prototype. The accounts below are for demo only.</p>
      </section>
      <main class="lgn-main" id="main" tabindex="-1"><div class="lgn-box">
        <div class="row" style="justify-content:space-between;margin-bottom:16px"><h2>Log in</h2></div>
        <form class="stack" data-form="login" novalidate>
          <label class="field"><span>Work email</span><input type="email" id="lg-email" autocomplete="username" placeholder="name@company.com" value="${esc(L.email)}"></label>
          <label class="field"><span>Password</span><input type="password" id="lg-pw" autocomplete="current-password" value="${esc(L.pw)}"></label>
          <p class="err" role="alert">${esc(L.err)}</p>
          <button class="btn primary block" type="submit">Log in</button>
        </form>
        <h3 style="margin:28px 0 8px">Demo accounts · password ${DEMO_PW}</h3>
        <ul class="accts">${Object.entries(USERS).map(([id, u]) => `<li><div><b>${esc(u.name)}</b> <span class="chip outline">${ROLE[u.role]}</span><div class="small muted">${esc(u.email)}</div><p class="small">${esc(ROLE_DESC[u.role])}</p><p class="small muted">Brand: ${u.role === 'admin' ? 'all' : u.brands.map(k => esc(BRANDS[k].name)).join(', ')}</p></div><button class="btn sm" data-act="quickLogin" data-id="${id}">Log in</button></li>`).join('')}</ul>
      </div></main>
    </div>`;
  }
  function login(id) {
    sessionUser = id; ui.brand = ''; ui.view = ''; ui.task = ''; ui.q = ''; ui.bell = false; ui.draft = {};
    try { localStorage.setItem(SESSION, id); } catch (e) { /* ignore */ }
    if (route()[0] === 'config' && USERS[id].role !== 'admin') location.hash = '#/list';
    render(); toast(`Logged in: ${USERS[id].name} · ${ROLE[USERS[id].role]}`);
  }

  // ---------------------------------------------------------------- khung trang
  const ICON = {
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
    flow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><path d="M10 6.5h4a3 3 0 013 3V14"/></svg>',
    cog: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></svg>',
  };
  function shell(r, body, arg) {
    const q = pool().filter(needsAction).length;
    const toSchedule = pool().filter(a => a.task === 'REVIEW' && a.sub === 'R2' && !a.interview).length;
    const nav = [['list', 'Applications', ICON.list, role() === 'admin' ? '' : q]];
    if (['academic', 'admin'].includes(role())) nav.push(['calendar', 'Interview calendar', ICON.cal, toSchedule]);
    nav.push(['workflow', 'Workflow & rules', ICON.flow, '']);
    if (role() === 'admin') nav.push(['config', 'Settings', ICON.cog, '']);
    const crumbs = r === 'app' ? `<a href="#/list">Applications</a> / <b>${esc(arg)}</b>` : `<b>${esc((nav.find(n => n[0] === r) || nav[0])[1])}</b>`;
    const nl = myNotifs(), unread = nl.filter(n => !n.read).length;
    const bell = `<div class="bell"><button class="icon-btn" data-act="bell" aria-expanded="${ui.bell}" aria-controls="bellp" aria-label="Notifications${unread ? `, ${unread} unread` : ''}" title="Notifications"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>${unread ? `<span class="bdg" aria-hidden="true">${unread > 99 ? '99+' : unread}</span>` : ''}</button>
      ${ui.bell ? `<div class="bellp" id="bellp" role="region" aria-label="Notifications"><div class="row"><b>Notifications</b><span class="spacer"></span>${unread ? '<button class="btn ghost sm" data-act="readAll">Mark all as read</button>' : ''}</div>
        ${nl.length ? `<ul>${nl.slice(0, 25).map(n => `<li><button class="${n.read ? '' : 'un'}" data-act="notif" data-id="${n.id}"><b>${esc(n.title)}</b><span>${esc(n.body)} · ${fDT(n.at)}</span></button></li>`).join('')}</ul>` : '<p class="muted small">No notifications yet.</p>'}</div>` : ''}</div>`;
    const brandSub = myBrands().length > 1 ? `${myBrands().length} brands` : esc(BRANDS[myBrands()[0]].name);
    return `<a class="skip" href="#main" data-act="skip">Skip to main content</a><div class="shell">
      <header class="top">
        <button class="icon-btn ghost-ic" data-act="menu" aria-expanded="${!!ui.menu}" aria-controls="sidenav" aria-label="${ui.menu ? 'Close menu' : 'Open menu'}" title="Menu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">${ui.menu ? '<path d="M18 6 6 18M6 6l12 12"/>' : '<path d="M4 6h16M4 12h16M4 18h16"/>'}</svg></button>
        <a class="top-brand" href="#/list" aria-label="MBA Admissions, back to applications"><span class="mark" aria-hidden="true">CRM</span><span class="top-brand-t">MBA Admissions</span></a>
        <nav class="crumbs" aria-label="Breadcrumb">${crumbs}</nav>
        <div class="whoami">
          <span class="today">Today: ${fD(TODAY.toISOString())} (demo)</span>
          ${bell}
          <span class="usr"><b>${esc(USERS[me()].name)}</b> <span class="chip outline">${ROLE[role()]}</span></span>
          <button class="icon-btn ghost-ic" data-act="logout" aria-label="Log out" title="Log out"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></svg></button>
        </div>
      </header>
      ${ui.menu ? `<div class="scrim" data-act="menu" aria-hidden="true"></div>
      <nav class="side" id="sidenav" aria-label="Main navigation">
        <div class="side-brand"><div><b>MBA Admissions</b><span>${brandSub}</span></div></div>
        ${myBrands().length > 1 ? `<label class="side-scope"><span>Brand</span><select data-change="brand">${['', ...myBrands()].map(k => `<option value="${k}" ${ui.brand === k ? 'selected' : ''}>${k ? esc(BRANDS[k].name) : 'All brands'}</option>`).join('')}</select></label>` : ''}
        ${nav.map(([k, l, i, c]) => { const on = r === k || (r === 'app' && k === 'list'); return `<a href="#/${k}" class="${on ? 'on' : ''}" ${on ? 'aria-current="page"' : ''}><span aria-hidden="true">${i}</span><span>${l}</span>${c ? `<span class="count">${c}<span class="sr"> tasks</span></span>` : ''}</a>`; }).join('')}
        <div class="side-foot">Prototype · sample data, stored in this browser.<br><button class="btn ghost sm" data-act="reset" style="padding-left:0">Reset sample data</button></div>
      </nav>` : ''}
      <div class="main">
        <main class="page" id="main" tabindex="-1">${body}</main>
      </div>
    </div>`;
  }

  // ---------------------------------------------------------------- danh sách
  const VIEWS = [
    ['queue', 'My queue', a => needsAction(a), r => r !== 'admin'],
    ['mine', 'My leads', a => a.sale === me(), r => r === 'sale'],
    ['all', 'All', () => true],
    ['schedule', 'Awaiting interview scheduling', a => a.task === 'REVIEW' && a.sub === 'R2' && !a.interview, r => r === 'academic' || r === 'admin'],
    ['sla', 'Over SLA', a => sla(a).st === 'over'],
    ['closed', 'Closed', a => isClosed(a)],
  ];
  const visibleViews = () => VIEWS.filter(v => !v[3] || v[3](role()));
  const PIPE = [['NEW', 'New', 'c-new'], ['REVIEW:R1', 'Round 1', 'c-review'], ['REVIEW:R2', 'Round 2', 'c-review'], ['REVIEW:R3', 'Round 3', 'c-review'], ['REVISE:DOCS|RESUB', 'Document request', 'c-applicant'], ['APPROVAL', 'Awaiting offer approval', 'c-approval'], ['OFFER_GRANTED|OFFER_SENT|REVISE:OFFER|REVISION_REJECTED', 'Offer in progress', 'c-offer'], ['OFFER_ACCEPTED|OFFER_REJECTED|REJECTED', 'Closed', 'c-final']];
  const pipeMatch = (key, a) => key.split('|').some(k => { const [t, s] = k.split(':'); return a.task === t && (!s || a.sub === s); });
  const ROLE_MSG = {
    sale: 'You can view every application, but only act on leads assigned to you: send the offer email, record the applicant’s reply, request an offer revision.',
    academic: 'Start review and submit the result of each round. You are also notified of offer revision requests and when an applicant responds to an offer.',
    operation: 'Receive applications that passed all 3 rounds, grant or reject offers, and decide on offer revision requests.',
    admin: 'Admin: full access, including changing any status and the Assigned Sale.',
  };


  function listPage() {
    const views = visibleViews();
    if (!views.some(v => v[0] === ui.view)) ui.view = views[0][0];
    const view = views.find(v => v[0] === ui.view);
    let rows = pool().filter(view[2]);
    if (ui.task) rows = rows.filter(a => pipeMatch(ui.task, a));
    if (ui.intake) rows = rows.filter(a => a.intake === ui.intake);
    if (ui.q) { const q = ui.q.toLowerCase(); rows = rows.filter(a => [a.code, a.name, a.email, a.ans.A03].join(' ').toLowerCase().includes(q)); }
    rows.sort((x, y) => new Date(y.since) - new Date(x.since));
    return `
      <div class="row"><div><h1>Applications${ui.brand ? ' ' + esc(BRANDS[ui.brand].name) : myBrands().length === 1 ? ' ' + esc(BRANDS[myBrands()[0]].name) : ''}</h1><p class="muted">${ROLE_MSG[role()]}</p></div></div>

      <div class="stackbar" aria-hidden="true">${PIPE.map(([k, l, c]) => { const n = pool().filter(a => pipeMatch(k, a)).length; return n ? `<i class="${c}" style="flex:${n}" title="${l}: ${n}"></i>` : ''; }).join('')}</div>
      <div class="pipe" role="group" aria-label="Filter by stage">${PIPE.map(([k, l, c]) => `<button data-act="pipe" data-k="${k}" class="${c} ${ui.task === k ? 'on' : ''}" aria-pressed="${ui.task === k}"><span class="lab">${stIcon(c)}${l}</span><b>${pool().filter(a => pipeMatch(k, a)).length}</b></button>`).join('')}</div>
      <div class="views" role="group" aria-label="Preset filters">${views.map(([k, l, f]) => `<button data-act="view" data-k="${k}" class="${ui.view === k ? 'on' : ''}" aria-pressed="${ui.view === k}">${l}<i>${pool().filter(f).length}</i></button>`).join('')}</div>
      <div class="card">
        <div class="filters">
          <label class="sr" for="q">Search applications</label><input type="search" id="q" data-input="q" placeholder="Search application code, name, email, phone" value="${esc(ui.q)}">
          <select data-change="intake" aria-label="Filter by intake"><option value="">All intakes</option>${Object.entries(CONFIG.intakes).map(([k, l]) => `<option value="${k}" ${ui.intake === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          ${ui.task ? `<button class="btn sm" data-act="pipe" data-k="${ui.task}">Clear status filter ✕</button>` : ''}
          <span class="spacer"></span><p class="small muted" aria-live="polite">${rows.length} applications<span class="scroll-hint"> · scroll sideways →</span></p>${role() === 'sale' ? '' : '<button class="btn sm" data-act="export">Export Excel</button>'}
        </div>
        ${rows.length ? `<div class="tblwrap"><div class="tbl" tabindex="0" role="region" aria-label="Applications table, scroll sideways for more columns"><table class="t"><caption class="sr">Application list, ${rows.length} results. Select an application code to open details.</caption><thead><tr><th scope="col">Application code</th><th scope="col">Applicant</th><th scope="col">Intake · submitted</th><th scope="col">Status</th><th scope="col">3 rounds</th><th scope="col">Assigned Sale</th><th scope="col">Time in status</th></tr></thead><tbody>
          ${rows.map(a => `<tr data-go="${a.code}">
            <td class="mono nw"><a class="code" href="#/app/${a.code}">${a.code}</a>${myBrands().length > 1 ? `<div class="bname">${esc(brandOf(a).name)}</div>` : ''}</td>
            <td><div class="who"><div><b>${esc(a.name)}</b><span>${esc(a.email)}</span></div></div></td>
            <td class="nw">${esc(a.intake === 'other' ? `Other (${a.ans.I03})` : CONFIG.intakes[a.intake].replace('Intake ', ''))}<div class="small muted mono">${fD(a.submittedAt)}</div></td>
            <td class="st">${chip(a)}${a.sub && a.task !== 'REVIEW' ? `<div class="sub">${esc(subLabel(a))}</div>` : ''}${tags(a)}</td>
            <td class="nw">${roundPills(a)}</td>
            <td class="small nw">${a.sale ? `${esc(uname(a.sale))}${a.sale === me() ? ' <span class="chip outline">You</span>' : ''}` : '<span class="muted">Unassigned</span>'}</td>
            <td class="nw">${slaCell(a)}</td></tr>`).join('')}
        </tbody></table></div></div>` : '<div class="empty">No applications match the filters.</div>'}
      </div>`;
  }
  function tags(a) {
    const t = [];
    const r = openRev(a);
    if (r && revExpired(r)) t.push('<span class="chip no">Link expired</span>');
    else if (r) t.push(`<span class="chip outline">Expires ${fD(r.expires)}</span>`);
    if (a.task === 'REVIEW' && a.sub === 'R2') t.push(a.interview ? `<span class="chip outline">Interview ${fD(a.interview.at)} ${fT(a.interview.at)}</span>` : '<span class="chip review">Awaiting scheduling</span>');
    return t.length ? `<div class="row" style="margin-top:4px;gap:4px">${t.join('')}</div>` : '';
  }


  // ---------------------------------------------------------------- chi tiết hồ sơ
  function detailPage(a) {
    const idx = stepIndex(a), tone = TASKS[a.task].tone, s = sla(a);
    const TABS = [['overview', 'Overview'], ['form', 'Form'], ['docs', 'Documents', Object.keys(a.docs).length], ['log', 'Activity log', a.history.length + a.emails.length]];
    if (!TABS.some(t => t[0] === ui.tab)) ui.tab = 'overview';
    const slaChip = s.lim == null ? '<span class="chip">No SLA</span>' : `<span class="chip ${s.st === 'over' ? 'no' : s.st === 'due' ? 'review' : 'ok'}">${s.st === 'over' ? 'Overdue' : s.st === 'due' ? 'Due' : 'On track'}</span>`;
    const endLabel = a.task === 'OFFER_ACCEPTED' ? 'Accepted' : a.task === 'OFFER_REJECTED' ? 'Rejected' : null;
    return `
      <section class="card dcard" aria-labelledby="who-h">
        <div class="dtop">
          <div class="who-name"><h1 id="who-h">${esc(a.name)}</h1><div class="row"><span class="chip outline mono">${a.code}</span>${brandChip(a)}<span class="muted">${esc(a.email)}</span></div></div>
          <div class="stbox ${tone}" role="group" aria-label="Current status">
            <div class="st-task">${stIcon(tone)}${esc(taskLabel(a))}</div>
            ${a.sub ? `<div class="st-sub">${esc(subLabel(a))}</div>` : ''}
            <div class="st-stage">${FINAL.includes(a.task) ? 'Closed · only Admin can change' : a.task === 'REJECTED' ? 'Ended · only Admin can change' : 'Stage Application and Offer'}</div>
          </div>
        </div>
        <dl class="facts">
          <div><dt>Intake</dt><dd>${esc(a.intake === 'other' ? `Other · preferred ${a.ans.I03}` : CONFIG.intakes[a.intake].replace('Intake ', ''))}</dd></div>
          <div><dt>Submitted</dt><dd>${fD(a.submittedAt)} <span class="sub">${fT(a.submittedAt)}</span></dd></div>
          <div><dt>Reviewer (Academic)</dt><dd>${a.academic ? esc(uname(a.academic)) : '<span class="sub">Not started</span>'}</dd></div>
          <div><dt>Assigned Sale</dt><dd>${a.sale ? esc(uname(a.sale)) : '<span class="sub">Unassigned</span>'}</dd></div>
          <div><dt>In current status</dt><dd class="slabadge">${s.days} ${s.days === 1 ? 'day' : 'days'}${s.lim != null ? ` / ${s.lim}` : ''} ${slaChip}</dd></div>
        </dl>
        <ol class="stepper ${tone}" aria-label="Application progress">${STEPS.map(([k, l, d], i) => { const cls = i < idx ? 'done' : i === idx ? 'cur' : ''; return `<li class="s ${cls}" ${i === idx ? 'aria-current="step"' : ''}><span class="sr">${i < idx ? 'Done: ' : i === idx ? 'Current: ' : 'Upcoming: '}</span>${k === 'END' && endLabel ? endLabel : l}${d ? `<em>${k === 'END' && endLabel ? 'Closed' : d}</em>` : ''}</li>`; }).join('')}</ol>
      </section>
      <div class="dgrid">
        <div class="card">
          <div class="tabs" role="tablist" aria-label="Application information">${TABS.map(([k, l, c]) => `<button role="tab" id="tab-${k}" aria-controls="tabpanel" data-act="tab" data-k="${k}" class="${ui.tab === k ? 'on' : ''}" aria-selected="${ui.tab === k}" tabindex="${ui.tab === k ? 0 : -1}">${l}${c ? `<i><span class="sr">(</span>${c}<span class="sr">)</span></i>` : ''}</button>`).join('')}</div>
          <div class="card-b" role="tabpanel" id="tabpanel" aria-labelledby="tab-${ui.tab}" tabindex="0">${TAB[ui.tab](a)}</div>
        </div>
        <aside class="panel card" aria-labelledby="panel-h">
          <div class="card-h"><h2 id="panel-h">Review process</h2><span class="small muted">You are ${ROLE[role()]}</span></div>
          <div class="card-b">${processBlock(a)}${adminBox(a)}</div>
        </aside>
      </div>`;
  }

  const DOC_EN = { U01: 'ID photo', U02: 'CV / Resume', U03: 'Degree certificate', U04: 'Transcript', U05: 'English certificate', U06: 'Proof of employment', U07: 'Other documents', U08: 'Scholarship letter' };
  const REASON_EN = { FIN: 'Finance / tuition', LOC: 'Location does not suit', ABROAD: 'Prefers studying abroad', QUALITY: 'Programme below expectations', COMPETITOR: 'Chose another school', INTERNAL: 'Switched to another ISB programme', MAJOR: 'Major does not fit', BRAND: 'School brand / reputation', FAMILY: 'Needs to discuss with family' };
  const stageEn = t => !t ? '' : t.replace(/^Rớt Round (\d)$/, 'Failed Round $1').replace('Từ chối ở bước duyệt offer', 'Rejected at offer approval').replace('Admin đặt trạng thái', 'Set by Admin');
  const methodEn = t => t === 'Tại buổi phỏng vấn' ? 'At the interview' : t;
  const CHECK_TXT = { ok: 'Valid', bad: 'Invalid', missing: 'Missing' };
  const revStatusChip = r => r.status === 'done' ? '<span class="chip ok">Submitted by applicant</span>' : r.status === 'expired' ? '<span class="chip no">Link expired</span>' : r.status === 'revoked' ? '<span class="chip">Replaced by new link</span>' : revExpired(r) ? '<span class="chip no">Link expired</span>' : `<span class="chip review">Waiting · ${Math.max(0, calDays(now(), r.expires))} days left</span>`;
  function availGrid(a) {
    const has = (t, d) => a.ans.Q10.some(([x, y]) => x === t && y === d);
    return `<div class="avail" style="max-width:300px"><div class="h"></div><div class="h">Weekday</div><div class="h">Weekend</div>${[['morning', 'Morning'], ['afternoon', 'Afternoon'], ['evening', 'Evening']].map(([t, l]) => `<div class="h">${l}</div>${['weekday', 'weekend'].map(d => `<div class="${has(t, d) ? 'y' : ''}">${has(t, d) ? '✓' : '–'}</div>`).join('')}`).join('')}</div>`;
  }

  const fileRow = (f, cl, tag) => `<div class="file">${tag ? `<span class="chip outline">${tag}</span>` : ''}<a href="#" data-act="preview" data-f="${esc(f.name)}" ${cl.download ? '' : 'aria-disabled="true" class="dis"'}>${esc(f.name)}</a><span class="muted small">${kb(f.size)}${f.at ? ` · ${fD(f.at)}` : ''}</span></div>`;

  const TAB = {
    overview(a) {
      const cl = can(a);
      let h = '';
      h += `<div class="sec" style="margin-top:0;padding-top:0;border-top:0"><h3>Ownership</h3><dl class="kv">
        <dt>Assigned Sale</dt><dd>${cl.assign ? `<label class="sr" for="assign">Assigned Sale</label><select id="assign" data-change="assign" style="max-width:260px"><option value="">Unassigned</option>${Object.entries(USERS).filter(([, u]) => u.role === 'sale' && u.brands.includes(a.brand)).map(([id, u]) => `<option value="${id}" ${a.sale === id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>` : esc(a.sale ? uname(a.sale) : 'Unassigned')}</dd>
        <dt>Reviewer (Academic)</dt><dd>${a.academic ? esc(uname(a.academic)) : '—'}</dd>
        <dt>Received</dt><dd>${fDT(a.submittedAt)}</dd>
      </dl></div>
      <div class="sec"><h3>Quick info</h3><dl class="kv">
        <dt>Source (Q08)</dt><dd>${esc(a.ans.Q08)}</dd><dt>Referrer (Q09)</dt><dd>${esc(a.ans.Q09 || '—')}</dd>
        <dt>English</dt><dd>${esc(a.ans.S03)}${a.ans.S05 ? ` · ${esc(a.ans.S05)}` : ''}${a.ans.S08 ? ` · planned test ${esc(a.ans.S08)}` : ''}</dd>
        <dt>Experience</dt><dd>Self-reported ${esc(a.ans.W02)} yrs (management ${esc(a.ans.W03)}) · system-calculated ${a.ans.expCalc.toFixed(1)} yrs (management ${a.ans.mgmtCalc.toFixed(1)})</dd>
      </dl><p class="small muted" style="margin-top:8px">View only. Data comes from the application form and cannot be edited in the CRM.</p></div>`;
      return h;
    },
    form(a) {
      const cl = can(a);
      const p08 = cl.p08 ? (ui.reveal === a.code ? `${esc(a.ans.P08)} <span class="small muted">(logged)</span>` : `•••••••${a.ans.P08.slice(-4)} <button class="btn ghost sm" data-act="reveal">Show</button>`) : `•••••••${a.ans.P08.slice(-4)} <span class="small muted">(this role sees only the last 4 digits)</span>`;
      const w = a.ans.W01;
      return `
      <p class="small muted" style="margin-bottom:12px">View only. Data is synced from the application form; the CRM does not create or edit applications.</p>
      <div class="sec"><h3>1. Interest</h3><dl class="kv"><dt>I01 Programme</dt><dd>${esc(brandOf(a).full)}</dd><dt>I02 Intake</dt><dd>${esc(CONFIG.intakes[a.intake])}</dd>${a.ans.I03 ? `<dt>I03 Preferred intake</dt><dd>${esc(a.ans.I03)}</dd>` : ''}</dl></div>
      <div class="sec"><h3>2. Identity</h3><dl class="kv">
        <dt>P02 Full name</dt><dd>${esc(a.name)}</dd><dt>P01 Gender</dt><dd>${esc(a.ans.P01)}</dd><dt>P03 Email</dt><dd>${esc(a.email)}</dd>
        <dt>P04 Date of birth</dt><dd>${esc(a.ans.P04)}</dd><dt>P07 Nationality</dt><dd>${esc(a.ans.P07)}</dd><dt>P08 National ID / Passport</dt><dd>${p08}</dd>
        <dt>A01–A05 Address</dt><dd>${esc(a.ans.A01 + ', ' + a.ans.A02)}</dd><dt>A03 Mobile</dt><dd>${esc(a.ans.A03)}</dd></dl></div>
      <div class="sec"><h3>3. Studies</h3><dl class="kv">${a.ans.S01.map(s => `<dt>S01 Degree</dt><dd>${esc(s.level)} · ${esc(s.major)} · ${esc(s.school)} · ${s.year}</dd>`).join('')}
        <dt>S03 Certificate</dt><dd>${esc(a.ans.S03)}</dd>${a.ans.S05 ? `<dt>S05 Overall</dt><dd>${esc(a.ans.S05)}</dd><dt>S07 Test date</dt><dd>${esc(a.ans.S07)}</dd>` : `<dt>S08 Planned test date</dt><dd>${esc(a.ans.S08)}</dd>`}</dl></div>
      <div class="sec"><h3>4. Work experience</h3>
        <table class="t"><thead><tr><th>Period</th><th>Company</th><th>Size</th><th>Job title</th><th>Level</th></tr></thead><tbody>${w.map(x => `<tr style="cursor:default"><td class="mono">${esc(x.from)} – ${esc(x.to)}</td><td>${esc(x.company)}<div class="small muted">${esc(x.industry)}</div></td><td>${esc(x.size)}</td><td>${esc(x.title)}</td><td>${esc(x.level)}</td></tr>`).join('')}</tbody></table>
        <p class="small" style="margin-top:8px">W02 self-reported <b>${esc(a.ans.W02)}</b> yrs · W03 self-reported <b>${esc(a.ans.W03)}</b> yrs · System-calculated from W01: <b>${a.ans.expCalc.toFixed(1)}</b> / <b>${a.ans.mgmtCalc.toFixed(1)}</b> yrs</p></div>
      <div class="sec"><h3>5. International</h3><dl class="kv"><dt>L01 Native language</dt><dd>${esc(a.ans.L01)}</dd></dl></div>
      <div class="sec"><h3>6. Additional questions</h3>${['Q01 Leading a team through a challenge', 'Q02 Outstanding professional achievement', 'Q03 Why an MBA now', 'Q04 Contribution to the cohort', 'Q05 Balancing work, family and study'].map((l, i) => `<p class="small muted" style="margin:${i ? 12 : 0}px 0 4px"><b>${l}</b> · ${a.ans.Q[i].split(/\s+/).length} words</p><div class="essay">${esc(a.ans.Q[i])}</div>`).join('')}
        <dl class="kv" style="margin-top:12px"><dt>Q08 Channel</dt><dd>${esc(a.ans.Q08)}</dd><dt>Q09 Referrer</dt><dd>${esc(a.ans.Q09 || '—')}</dd><dt>Q10 Availability</dt><dd>${availGrid(a)}</dd></dl></div>
      <div class="sec"><h3>7. Commitments</h3><p>✓ C1 Information is truthful · ✓ C2 Agrees to PSO verifying with employers and schools · ✓ C3 Agrees to the Privacy Policy</p></div>`;
    },
    docs(a) {
      const cl = can(a);
      return `<p class="muted small" style="margin-bottom:8px">${cl.download ? 'Files are renamed as &lt;Application code&gt;_&lt;Document code&gt;_&lt;sequence&gt;.' : `Download is available only after Academic starts the review${role() === 'sale' ? ', and only for leads assigned to you' : ''}.`}</p>
        ${DOCS.map(d => {
          const files = a.docs[d.code] || [], chk = a.checks[d.code], o = a.originals[d.code];
          return `<div class="doc-row"><span class="doc-code">${d.code}</span>
            <div><b>${esc(d.label)}</b> ${d.required ? '' : '<span class="small muted">(optional)</span>'}
              <div class="stack-sm" style="margin-top:4px">${files.length ? files.map(f => `<div class="file"><a href="#" data-act="preview" data-f="${esc(f.name)}" ${cl.download ? '' : 'aria-disabled="true" class="dis"'}>${esc(f.name)}</a> <span class="muted small">${kb(f.size)} · ${esc(f.src)}</span>${f.src !== 'Initial submission' && a.newDocs.includes(d.code) ? '<span class="new">NEW</span>' : ''}</div>`).join('') : `<span class="small ${d.required ? 'miss' : 'muted'}">Missing</span>`}</div>
              ${a.checkNotes[d.code] && chk === 'bad' ? `<p class="small err" style="margin-top:4px">${esc(a.checkNotes[d.code])}</p>` : ''}
            </div>
            <div></div></div>`;
        }).join('')}
        ${a.offers.length ? `<div class="sec"><h3>Offer letter</h3>${a.offers.map(o => fileRow(Object.assign({ at: o.at }, o.file), cl, `Offer v${o.v}`)).join('')}</div>` : ''}`;
    },
    log(a) {
      const cl = can(a), f = ui.logF || 'all';
      const ev = [];
      a.history.forEach(h => ev.push({ at: h.at, by: h.by, type: h.kind === 'note' ? 'note' : h.status ? 'status' : 'act', h }));
      a.emails.forEach(e => ev.push({ at: e.at, by: 'system', type: 'mail', e }));
      a.audit.forEach(x => ev.push({ at: x.at, by: x.by, type: 'audit', x }));
      const F = [['all', 'All'], ['status', 'Status'], ['note', 'Notes'], ['mail', 'Email'], ['audit', 'Data access']];
      const cnt = k => k === 'all' ? ev.length : ev.filter(e => e.type === k || (k === 'status' && e.type === 'act')).length;
      const list = byTimeDesc(ev).filter(e => f === 'all' || e.type === f || (f === 'status' && e.type === 'act'));
      const stChip = (t, label) => t && TASKS[t] ? tchip(TASKS[t].tone, esc(label)) : `<span class="chip outline">${esc(label)}</span>`;
      const body = e => {
        if (e.type === 'status') return `<div class="ev-move">${e.h.from ? `${stChip(e.h.ft, e.h.from)}<span class="ev-ar" aria-hidden="true">→</span><span class="sr">to</span>` : ''}${stChip(e.h.tt, e.h.to)}</div>${e.h.note ? `<blockquote class="ev-note">${esc(e.h.note)}</blockquote>` : ''}`;
        if (e.type === 'note') return `<blockquote class="ev-note">${esc(e.h.note)}</blockquote>`;
        if (e.type === 'act') return `<p>${esc(e.h.note || '')}</p>`;
        if (e.type === 'mail') return `<p><b>${esc(MAIL_NAME[e.e.code] || e.e.code)}</b> sent to ${esc(e.e.to)}</p><p class="small muted">${esc(e.e.subject)}</p>`;
        return `<p>${esc(e.x.action)}</p>`;
      };
      const TYPE = { status: 'Status change', act: 'Action', note: 'Note', mail: 'Email', audit: 'Data access' };
      return `${cl.note ? `<div class="ev-add"><label class="sr" for="lognote">Internal note</label><textarea id="lognote" placeholder="Add an internal note (visible only to CRM users)"></textarea><button class="btn" data-act="addNote">Add note</button></div>` : ''}
        <div class="ev-filter" role="group" aria-label="Filter activity log">${F.map(([k, l]) => `<button class="${f === k ? 'on' : ''}" data-act="logF" data-k="${k}" aria-pressed="${f === k}">${l} <i>${cnt(k)}</i></button>`).join('')}</div>
        ${list.length ? `<ol class="evl">${list.map(e => `<li class="ev t-${e.type}" style="${e.type === 'status' && e.h.tt && TASKS[e.h.tt] ? '' : ''}"><span class="ev-dot ${e.type === 'status' && e.h.tt && TASKS[e.h.tt] ? TASKS[e.h.tt].tone : ''}" aria-hidden="true"></span>
          <div class="ev-hd"><b>${esc(e.by === 'system' ? 'System' : uname(e.by))}</b><span class="ev-role">${esc(e.by === 'system' ? 'Automatic' : roleLabel(e.by))}</span><span class="ev-type">${TYPE[e.type]}</span><time>${fDT(e.at)}</time></div>
          ${body(e)}</li>`).join('')}</ol>` : '<p class="muted">No events.</p>'}`;
    },
  };
  function reviseNote(a, cl) {
    const r = a.offerRevise; if (!r) return '';
    return `<div class="note info" style="margin-bottom:16px"><b>Offer revision request</b>${esc(r.note)}<p class="small muted">${esc(uname(r.by))} · ${fDT(r.at)}</p>${r.proof ? fileRow(r.proof, cl, 'Evidence') : ''}
      ${r.decision ? `<p style="margin-top:8px"><b>${r.decision.type === 'approved' ? 'Approved: new offer granted' : 'Declined: previous offer kept'}</b> · ${esc(uname(r.decision.by))} · ${fDT(r.decision.at)}</p>${r.decision.note ? `<p class="small">${esc(r.decision.note)}</p>` : ''}` : ''}</div>`;
  }

  // ---------------------------------------------------------------- panel "Việc cần làm"
  const btn = (act, label, cls = '', extra = '') => `<button class="btn block ${cls}" data-act="${act}" ${extra}>${label}</button>`;
  const waitFor = (who, what) => `<div class="wait"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 5v3.2l2 1.3"/></svg><div><b>Waiting for ${esc(who)}</b><p>${what}</p></div></div>`;
  const fileInput = (key, label, a) => { const f = ui.draft[a.code + key]; return `<div class="filepick"><span class="eyebrow">${label}</span>${f ? `<div class="row"><span class="chip ok">${esc(f.name)}</span><span class="small muted">${kb(f.size)}</span><button class="btn ghost sm" data-act="clearFile" data-k="${key}">Remove</button></div>` : `<div class="row"><label class="btn sm">Choose file<input type="file" class="sr" data-file="${key}" accept=".pdf"></label><button class="btn ghost sm" data-act="sampleFile" data-k="${key}">Use sample file</button></div>`}</div>`; };
  const resultForm = (round, opts = {}) => `
    <div class="stack">
      <h3 class="eyebrow" id="res-h">${round === 'R1' ? 'Round 1' : round === 'R2' ? 'Round 2' : 'Round 3'} result</h3>
      <div class="seg" role="radiogroup" aria-labelledby="res-h">
        <label><input type="radio" name="res" value="pass" ${opts.passDisabled ? 'disabled aria-describedby="pass-why"' : ''}><span class="pass">Pass</span></label>
        <label><input type="radio" name="res" value="fail" ${opts.locked ? 'disabled' : ''}><span class="fail">Fail</span></label>
      </div>
      ${opts.passDisabled ? `<p class="small" id="pass-why" style="color:var(--warn-fg, #84560A)">${opts.passDisabled}</p>` : ''}
      <label class="field"><span>Note <span class="muted">(required for Fail)</span></span><textarea id="res-note" placeholder="Reason or comments for this result"></textarea></label>
      <p class="small muted fail-only" hidden>Fail moves the application to Application Rejected immediately. Only Admin can change it back.</p>
      <p class="err" role="alert" id="res-err"></p>
      <button class="btn primary block" data-act="saveResult" data-round="${round}" ${opts.locked ? 'disabled' : ''}>Submit result</button>
    </div>`;

  function panel(a) {
    const cl = can(a);
    switch (a.task) {
      case 'NEW':
        return cl.start ? `<div class="p-sec stack-sm"><p><b>New application.</b> Quick check, then start Round 1.</p>${missingNote(a)}${a.intake === 'other' ? `<div class="note info small">Intake <b>Other</b> – preferred ${esc(a.ans.I03)}. Operation sets the official intake when granting the offer.</div>` : ''}</div>${btn('start', 'Start review · Round 1', 'primary')}` : waitFor('Academic', 'New application, waiting for Academic to start the review.');
      case 'REVIEW': return a.sub === 'R1' ? panelR1(a, cl) : a.sub === 'R2' ? panelR2(a, cl) : panelR3(a, cl);
      case 'REVISE':
        if (a.sub === 'OFFER') return panelReviseOffer(a, cl);
        return panelDocs(a, cl);
      case 'RESUB': {
        const last = a.revisions.filter(x => x.status === 'done').slice(-1)[0];
        const body = `<div class="p-sec stack-sm"><p><b>Applicant submitted documents${last ? ` ${fDT(last.doneAt)}` : ''}.</b></p>${last ? `<ul style="margin:0;padding-left:18px">${last.items.map(it => `<li>${it.code} ${esc(docOf(it.code).label)}</li>`).join('')}</ul>` : ''}<p class="small muted">New files are tagged NEW in the Documents tab. Old files are kept.</p></div>`;
        return cl.docsManage ? body + btn('resume', `Resume review · ${TASKS.REVIEW.subs[reviseOrigin(a)]}`, 'primary') : body + waitFor('Academic', 'Academic resumes the review of the current round.');
      }
      case 'APPROVAL': return panelApproval(a, cl);
      case 'OFFER_GRANTED': {
        const o = latestOffer(a);
        const body = `<p class="stg-line" style="margin-bottom:10px">Offer v${o.v} granted ${fDT(o.at)} · ${esc(uname(o.by))}.</p>`;
        return cl.send ? body + `<p class="small muted" style="margin-bottom:10px">Call the lead first, then email the offer from the CRM. This confirms the email was sent.</p>${btn('sendOffer', 'Email offer to applicant', 'primary')}` : body + waitFor(`${a.sale ? uname(a.sale) : 'assigned Sale'} (Sale)`, 'Sale calls the lead, emails the offer and marks it as sent.');
      }
      case 'OFFER_SENT': case 'REVISION_REJECTED': {
        const o = latestOffer(a);
        const head = a.task === 'REVISION_REJECTED' ? '<div class="note warn small" style="margin-bottom:12px"><b>Revision declined.</b> The previous offer stands. Waiting for the applicant\'s final answer.</div>' : '';
        const body = `${head}<p class="stg-line" style="margin-bottom:10px">Offer v${o.v} sent · ${fDT(o.sentAt)} · ${esc(uname(o.sentBy))}</p>`;
        if (!cl.outcome) return body + waitFor(`${a.sale ? uname(a.sale) : 'assigned Sale'} (Sale)`, 'Waiting for the applicant to accept, reject or ask for a better offer.');
        return body + `<div class="p-sec"><h3 class="eyebrow">Applicant's answer</h3><div class="stack-sm">${btn('accept', 'Accepted', 'primary')}${btn('rejectOffer', 'Rejected', 'danger')}</div></div>
          ${cl.revise ? `<div class="p-sec stack"><h3 class="eyebrow">Request a revision?</h3><p class="small muted">Operation then decides: grant a new offer or keep this one. Limit ${CONFIG.maxOfferRevisions} per application.</p>
            <label class="field"><span>What the applicant asks for (required)</span><textarea id="rv-note" placeholder="E.g. competing offer, wants a higher scholarship"></textarea></label>
            ${fileInput('proof', 'Evidence (optional)', a)}<p class="err" role="alert" id="rv-err"></p>${btn('requestRevise', 'Request revision')}</div>` : (a.task === 'OFFER_SENT' && a.offerReviseCount ? '<p class="small muted">The revision for this application has been used.</p>' : '')}`;
      }
      case 'OFFER_ACCEPTED': return '<div class="note ok"><b>Offer accepted.</b><p class="small">Application closed. Only Admin can change it.</p></div>';
      case 'OFFER_REJECTED': return `<div class="note"><b>Offer rejected.</b><p class="small">Reason: ${esc(REASON_EN[a.sub] || OFFER_REASONS[a.sub])}. Application closed, only Admin can change it.</p></div>`;
      case 'REJECTED': return `<div class="note err"><b>Application Rejected</b><p class="small">${esc(a.rejection ? stageEn(a.rejection.stage) : '')}${a.rejection && a.rejection.reason ? ` · ${esc(a.rejection.reason)}` : ''}</p><p class="small">Closed. Only Admin can change the status.</p></div>`;
    }
    return '';
  }
  // Khối "Việc cần làm": 3 vòng + Offer. Thẻ đang làm chứa luôn hành động của vai trò hiện tại.
  function processBlock(a) {
    const cl = can(a);
    const curRound = a.task === 'NEW' ? 'R1' : a.task === 'REVIEW' ? a.sub : (a.task === 'REVISE' && a.sub !== 'OFFER') || a.task === 'RESUB' ? reviseOrigin(a) : null;
    const meta = (by, at) => `<p class="stg-meta">${esc(uname(by))} · ${fDT(at)}</p>`;
    const card = (n, cls, title, badge, inner) => `<section class="stg ${cls}" aria-label="Step ${n}: ${esc(title)}"><span class="stg-n" aria-hidden="true">${cls === 'pass' ? '✓' : cls === 'fail' ? '✕' : n}</span><div class="stg-b"><h3>${title} ${badge}</h3>${inner}</div></section>`;
    const NAMES = { R1: 'Application review', R2: 'Interview', R3: 'Document validation' };
    const rounds = ['R1', 'R2', 'R3'].map((r, i) => {
      const last = a.rounds.filter(x => x.round === r).slice(-1)[0];
      const isCur = curRound === r && !last;
      const cls = last ? (last.result === 'pass' ? 'pass' : 'fail') : isCur ? 'act' : 'lock';
      const badge = last ? `<span class="chip ${last.result === 'pass' ? 'ok' : 'no'}">${last.result === 'pass' ? 'Pass' : 'Fail'}</span>`
        : !isCur ? '<span class="stg-muted">Locked</span>'
        : a.task === 'NEW' ? tchip('c-new', 'Not started') : a.task === 'REVISE' ? tchip('c-applicant', 'Waiting for documents') : a.task === 'RESUB' ? tchip('c-resub', 'Resubmitted') : tchip('c-review', 'In progress');
      let inner = '';
      if (r === 'R2' && a.interview && !isCur) inner += `<p class="stg-line">Scheduled: ${fDT(a.interview.at)} · ${esc(a.interview.who)} · ${a.interview.mode === 'online' ? 'Online' : 'In person'}</p>`;
      if (last) inner += `${last.note ? `<blockquote class="ev-note">${esc(last.note)}</blockquote>` : ''}${meta(last.by, last.at)}`;
      a.revisions.filter(x => x.origin === r && x.status !== 'open').forEach(x => { inner += `<p class="stg-line">Document request ${x.items.map(it => it.code).join(', ')} · ${revStatusChip(x)}</p>`; });
      if (isCur) {
        if (a.task === 'NEW') inner += cl.start ? `<div class="stg-act stack-sm">${missingNote(a)}${a.intake === 'other' ? `<div class="note small">Intake <b>Other</b> · preferred ${esc(a.ans.I03)}. Operation sets the official intake when granting the offer.</div>` : ''}${btn('start', 'Start review', 'primary')}</div>` : waitFor('Academic', 'Academic starts the review.');
        else if (a.task === 'REVIEW') inner += `<div class="stg-act">${r === 'R1' ? panelR1(a, cl) : r === 'R2' ? panelR2(a, cl) : panelR3(a, cl)}</div>`;
        else if (a.task === 'REVISE') inner += `<div class="stg-act">${panelDocs(a, cl)}</div>`;
        else {
          const lr = a.revisions.filter(x => x.status === 'done').slice(-1)[0];
          inner += `<div class="stg-act stack-sm"><p>Applicant submitted${lr ? ` ${lr.items.map(it => it.code).join(', ')} at ${fDT(lr.doneAt)}` : ''}. New files are tagged NEW in the Documents tab.</p>${cl.docsManage ? btn('resume', 'Resume this round', 'primary') : waitFor('Academic', 'Academic resumes this round.')}</div>`;
        }
      }
      return card(i + 1, cls, `Round ${i + 1} · ${NAMES[r]}`, badge, inner);
    }).join('');

    // Thẻ 4: Offer
    const offers = a.offers.length ? `<div class="stg-files">${a.offers.slice().reverse().map(o => fileRow(Object.assign({ at: o.at }, o.file), cl, `Offer v${o.v}`)).join('')}</div>` : '';
    const opRejected = a.task === 'REJECTED' && a.rejection && !/^Failed Round/.test(a.rejection.stage);
    let c4;
    switch (a.task) {
      case 'APPROVAL': c4 = card(4, 'act', 'Offer', tchip('c-approval', 'Waiting for approval'), `<div class="stg-act">${panelApproval(a, cl)}</div>`); break;
      case 'OFFER_GRANTED': c4 = card(4, 'act', 'Offer', tchip('c-offer', 'Granted · to send'), offers + `<div class="stg-act">${panel(a)}</div>`); break;
      case 'OFFER_SENT': case 'REVISION_REJECTED': c4 = card(4, 'act', 'Offer', a.task === 'OFFER_SENT' ? tchip('c-offer', 'Sent · awaiting answer') : tchip('c-applicant', 'Revision declined · awaiting answer'), offers + reviseNote(a, cl) + `<div class="stg-act">${panel(a)}</div>`); break;
      case 'REVISE': if (a.sub === 'OFFER') { c4 = card(4, 'act', 'Offer', tchip('c-applicant', 'Waiting for revision decision'), offers + `<div class="stg-act">${panelReviseOffer(a, cl)}</div>`); break; }
      // fallthrough
      default:
        if (a.task === 'OFFER_ACCEPTED') c4 = card(4, 'pass', 'Offer', '<span class="chip ok">Accepted</span>', offers + reviseNote(a, cl) + (a.outcome ? `${a.outcome.note ? `<blockquote class="ev-note">${esc(a.outcome.note)}</blockquote>` : ''}${meta(a.outcome.by, a.outcome.at)}` : '') + '<p class="stg-line">Application closed. Only Admin can change it.</p>');
        else if (a.task === 'OFFER_REJECTED') c4 = card(4, 'fail', 'Offer', `<span class="chip no">Rejected</span>`, offers + reviseNote(a, cl) + `<p class="stg-line">Reason: <b>${esc(REASON_EN[a.sub] || OFFER_REASONS[a.sub] || '')}</b></p>${a.outcome ? `${a.outcome.note ? `<blockquote class="ev-note">${esc(a.outcome.note)}</blockquote>` : ''}${meta(a.outcome.by, a.outcome.at)}` : ''}<p class="stg-line">Application closed. Only Admin can change it.</p>`);
        else if (opRejected) c4 = card(4, 'fail', 'Offer', '<span class="chip no">Declined by school</span>', `<p class="stg-line">${esc(stageEn(a.rejection.stage))}</p>${a.rejection.reason ? `<blockquote class="ev-note">${esc(a.rejection.reason)}</blockquote>` : ''}${meta(a.rejection.by, a.rejection.at)}`);
        else c4 = card(4, 'lock', 'Offer', '<span class="stg-muted">Unlocks after Round 3 Pass</span>', '');
    }
    const closed = a.task === 'REJECTED' ? `<div class="note err" style="margin-bottom:12px"><b>Application Rejected</b> · ${esc(a.rejection ? stageEn(a.rejection.stage) : '')}. Closed, only Admin can change the status.</div>` : '';
    return `${closed}<div class="stgs">${rounds}${c4}</div>`;
  }
  function missingNote(a) {
    const missing = DOCS.filter(d => d.required && !(a.docs[d.code] || []).length);
    return missing.length ? `<div class="note warn small">Missing required documents: <b>${missing.map(d => d.code).join(', ')}</b>. You can request them in Round 1.</div>` : '<div class="note ok small">All 7 required documents received.</div>';
  }
  function panelR1(a, cl) {
    if (!cl.round) return waitFor('Academic', 'Academic is reviewing the application form (Round 1).');
    return `<div class="p-sec">${resultForm('R1')}</div>
      ${cl.docs ? btn('reviseDocs', 'Request documents') : ''}`;
  }
  function panelR2(a, cl) {
    const iv = a.interview;
    if (!cl.round) return iv ? waitFor('Academic', `Interview ${fDT(iv.at)} · ${esc(iv.who)}. Academic records the result after the interview.`) : waitFor('Academic', 'Academic schedules the interview.');
    return `<div class="p-sec stack-sm">${iv ? `<p><b>Interview:</b> ${fDT(iv.at)} · ${iv.dur} min</p><p class="small">${esc(iv.who)} · ${iv.mode === 'online' ? 'Online' : 'In person'} · ${esc(iv.place)}</p>${btn('schedule', 'Reschedule')}` : `<p><b>No interview scheduled yet.</b></p><span class="eyebrow">Applicant availability (Q10)</span>${availGrid(a)}${btn('schedule', 'Schedule interview', 'primary')}<p class="small muted">Save the schedule before recording the Round 2 result.</p>`}</div>
      <div class="p-sec">${resultForm('R2', { locked: !iv, passDisabled: iv ? '' : 'Schedule the interview first.' })}</div>`;
  }
  function panelR3(a, cl) {
    if (!cl.round) return waitFor('Academic', 'Academic is validating the documents (Round 3).');
    return `<div class="p-sec">${resultForm('R3')}</div>
      ${cl.docs ? btn('reviseDocs', 'Request documents') : ''}`;
  }
  function panelDocs(a, cl) {
    const r = openRev(a); if (!r) return '';
    const exp = revExpired(r);
    const body = `<div class="p-sec stack-sm"><div class="row"><b>Waiting for applicant documents</b><span class="spacer"></span>${revStatusChip(r)}</div>
      <ul style="margin:0;padding-left:18px">${r.items.map(it => `<li><b>${it.code}</b> ${esc(DOC_EN[it.code] || docOf(it.code).label)}${it.reason ? `<div class="small muted">${esc(it.reason)}</div>` : ''}</li>`).join('')}</ul>
      <p class="small muted">Sent ${fDT(r.sentAt)} · expires ${fDT(r.expires)} · reminder ${CONFIG.remindBeforeDays} days before</p>
      ${!exp ? `<p class="small"><a href="#/revise/${r.token}" target="_blank" rel="noopener">Open applicant upload page (demo) ↗</a></p>` : '<div class="note err small">Link expired. Sale contacts the applicant; Academic resends the link or marks Fail.</div>'}</div>`;
    if (!cl.docsManage) return body + waitFor('applicant', 'The applicant uploads via the link, no login needed.');
    return body + `<div class="stack-sm">${btn('resend', 'Resend link (old link stops working)', exp ? 'primary' : '')}${exp ? btn('failExpired', 'Fail: documents not submitted', 'danger') : ''}</div>`;
  }
  function panelApproval(a, cl) {
    const summary = `<p class="stg-line" style="margin-bottom:12px">All 3 rounds passed. The school decides: grant an offer (upload the letter) or reject.</p>`;
    if (!cl.approve) return summary + waitFor('Operation', 'Operation records the school decision: grant offer or reject.');
    const hasFile = !!ui.draft[a.code + 'offer'];
    return summary + `<div class="p-sec stack">
      ${fileInput('offer', 'Offer letter (required to grant)', a)}
      <label class="field"><span>Official intake</span><select id="of-intake">${Object.entries(CONFIG.intakes).filter(([k]) => k !== 'other').map(([k, l]) => `<option value="${k}" ${a.intake === k ? 'selected' : ''}>${l}</option>`).join('')}${a.intake === 'other' ? '<option value="" selected>Choose intake…</option>' : ''}</select></label>
      <label class="field"><span>Note <span class="muted">(required to reject)</span></span><textarea id="of-note" placeholder="Note, or the school's reason if rejecting"></textarea></label>
      <p class="err" role="alert" id="of-err"></p>
      <div class="row"><button class="btn danger" data-act="rejectFinal">Reject application</button><span class="spacer"></span><button class="btn primary" data-act="grant" ${hasFile ? '' : 'disabled aria-describedby="of-need"'}>Grant offer</button></div>
      ${hasFile ? '' : '<p class="small muted" id="of-need">Upload the offer letter to enable Grant offer.</p>'}</div>`;
  }
  function panelReviseOffer(a, cl) {
    const r = a.offerRevise;
    const body = `<div class="p-sec">${reviseNote(a, cl)}</div>`;
    if (!cl.decideRevise) return body + waitFor('Operation', 'Operation decides: grant a new offer or keep the current one. Academic is notified.');
    const hasFile = !!ui.draft[a.code + 'offer'];
    return body + `<div class="p-sec stack">
      <label class="field"><span>Note <span class="muted">(visible to Sale)</span></span><textarea id="dr-note"></textarea></label>
      ${fileInput('offer', 'New offer letter (required to approve)', a)}
      <div class="stack-sm"><button class="btn primary block" data-act="reviseApprove" ${hasFile ? '' : 'disabled'}>Approve: grant new offer</button>${btn('reviseDecline', 'Decline: keep previous offer')}</div>
      ${hasFile ? '' : '<p class="small muted">Upload the new offer letter to enable Approve.</p>'}</div>`;
  }
  function adminBox(a) {
    if (!can(a).override) return '';
    const opts = [];
    Object.entries(TASKS).forEach(([k, t]) => {
      if (k === 'REVIEW') Object.entries(t.subs).forEach(([s, l]) => opts.push([`${k}:${s}`, `${t.label} · ${l.split(' – ')[0]}`]));
      else if (k === 'REVISE') opts.push(['REVISE:OFFER', `${t.label} · Revise – Offer`]);
      else if (k === 'OFFER_REJECTED') opts.push(['OFFER_REJECTED:FIN', `${t.label}`]);
      else if (k === 'REJECTED') opts.push(['REJECTED:ADMIN', t.label]);
      else opts.push([k, t.label]);
    });
    const cur = `${a.task}${a.sub ? ':' + a.sub : ''}`;
    return `<details class="adm"><summary>Admin · change status</summary><div class="stack" style="margin-top:12px">
      <label class="field"><span>New status</span><select id="ad-st">${opts.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <label class="field"><span>Reason <span class="muted">(optional)</span></span><textarea id="ad-note"></textarea></label>
      <button class="btn block" data-act="adminStatus">Apply status</button></div></details>`;
  }

  // ---------------------------------------------------------------- các trang khác
  function workflowPage() {
    const B = (t, s) => tchip(TASKS[t].tone, esc(s || TASKS[t].label));
    // Sơ đồ: cột trái là đường chính, cột phải là các lựa chọn tại mỗi điểm quyết định (chỉ chọn 1)
    const END = '<span class="wf-end">End · application locked</span>';
    const GO = '<span class="wf-go">Continue to the next step <span aria-hidden="true">↓</span></span>';
    const loop = t => `<span class="wf-loop"><span aria-hidden="true">↺</span> ${t}</span>`;
    // Mỗi bước là 1 box: trái = trạng thái + ai xử lý, phải = các lựa chọn. Mũi tên nối liền 2 box cạnh nhau.
    const node = (t, label, who, note, right) => `<section class="wf-stage" aria-label="${esc(label || TASKS[t].label)}"><div class="wf-node"><div class="wf-head">${B(t, label)}</div><p class="wf-who">Handled by: <b>${who}</b></p>${note ? `<p class="wf-note">${note}</p>` : ''}</div><div class="wf-right">${right}</div></section>`;
    const none = t => `<p class="wf-none">${t}</p>`;
    const step = t => `<div class="wf-step"><span class="wf-line" aria-hidden="true"></span><span>${t}</span></div>`;
    const dec = (who, list, sub) => `<div class="wf-dec${sub ? ' sub' : ''}"><p class="wf-dec-h"><span class="wf-or">Choose 1 of ${list.length}</span>${who}</p><ul class="wf-br">${list.map(([cond, tgt, kind]) => `<li class="${kind || ''}"><span class="wf-cond">${cond}</span><span class="wf-ar" aria-hidden="true">→</span><div class="wf-tgt"><span class="sr">Leads to: </span>${tgt}</div></li>`).join('')}</ul></div>`;
    const flow = `<div class="wf" role="group" aria-label="Workflow diagram">
        ${node('NEW', '', 'System', 'Created automatically when the applicant submits the form.', none('No choices: waiting for Academic to start the review.'))}
        ${step('Academic clicks <b>Start review</b>')}
        ${node('REVIEW', 'Under Review · Round 1 → 2 → 3', 'Academic', 'Round 2 requires a saved interview schedule before a result can be recorded.', dec('Academic records each round’s result', [
          ['Pass', `<span>Moves to the next round. Pass at Round 3 then</span> ${GO}`, 'k-go'],
          ['Fail + reason (required)', `${B('REJECTED')} ${END}`, 'k-end'],
          ['Missing / wrong documents (Round 1 and Round 3 only)', `<div class="wf-chain">${B('REVISE', 'Waiting for Revise · Documents')}<span class="wf-ar" aria-hidden="true">→</span>${B('RESUB')}</div>${loop('Applicant submits via the upload link, Academic resumes the review at the same round')}`, 'k-loop'],
        ]))}
        ${step('Automatic when Round 3 is <b>Pass</b>')}
        ${node('APPROVAL', '', 'Operation', '', dec('Operation decides', [
          ['Grant offer + upload offer letter (required)', GO, 'k-go'],
          ['Reject + reason (required)', `${B('REJECTED')} ${END}`, 'k-end'],
        ]))}
        ${step('Operation <b>grants the offer</b>')}
        ${node('OFFER_GRANTED', '', 'Assigned Sale', '', none('No choices: Sale calls the lead, then sends the offer email.'))}
        ${step('Sale <b>sends the offer email</b>')}
        ${node('OFFER_SENT', '', 'Assigned Sale', 'Records the applicant’s response.', dec('Sale records the response', [
          ['Applicant accepts', `${B('OFFER_ACCEPTED')} ${END}`, 'k-go'],
          ['Applicant declines + 1 of 9 reasons', `${B('OFFER_REJECTED')} ${END}`, 'k-end'],
          ['Applicant requests an offer revision (max 1 time)', `${B('REVISE', 'Waiting for Revise · Offer')}${dec('Operation decides', [
            ['Approve + upload new offer letter', `${B('OFFER_GRANTED')}${loop('Back to Offer Granted, Sale resends the offer email')}`, 'k-loop'],
            ['Decline, keep the original offer', `${B('REVISION_REJECTED')}${dec('Sale records the response', [
              ['Applicant accepts', `${B('OFFER_ACCEPTED')} ${END}`, 'k-go'],
              ['Applicant declines + reason', `${B('OFFER_REJECTED')} ${END}`, 'k-end'],
            ], true)}`, 'k-loop'],
          ], true)}`, 'k-loop'],
        ]))}
      </div>
      <p class="small muted" style="margin-top:12px">Admin can change to any status, including closed applications. Every irreversible action has a confirmation dialog.</p>`;
    // Bảng chuyển trạng thái: gom theo giai đoạn, lọc theo vai trò
    const TR = [
      ['Application review · 3 rounds', [
        [[B('NEW')], [B('REVIEW', 'Under Review · R1')], 'Start review', 'Academic', ['Confirmation dialog'], ['Sale'], 'Documents can be downloaded from here.'],
        [[B('REVIEW', 'Under Review · R1')], [B('REVIEW', 'Under Review · R2')], 'Pass', 'Academic', [], ['Sale'], 'Note is optional.'],
        [[B('REVIEW', 'Under Review · R2')], [B('REVIEW', 'Under Review · R3')], 'Pass', 'Academic', ['Interview schedule saved'], ['Sale'], 'Saving the schedule sends an invitation to the applicant.'],
        [[B('REVIEW', 'Under Review · R3')], [B('APPROVAL')], 'Pass', 'Academic', [], ['Operation', 'Sale'], 'System moves it to approval automatically.'],
        [[B('REVIEW', 'Under Review · R1/R2/R3')], [B('REJECTED')], 'Fail', 'Academic', ['Reason (≥ 10 characters)', 'Confirmation dialog'], ['Sale', 'Applicant email'], 'Application closed.'],
      ]],
      ['Document request', [
        [[B('REVIEW', 'Under Review · R1/R3')], [B('REVISE', 'Revise · Documents')], 'Request documents', 'Academic', ['Select ≥ 1 document', `Max ${CONFIG.maxDocRevisions} times per application`], ['Sale', 'Applicant email'], `Single-use link, expires after ${CONFIG.linkDays} days.`],
        [[B('REVISE', 'Revise · Documents')], [B('RESUB')], 'Upload via link', 'Applicant', ['Link valid and unused'], ['Academic', 'Sale'], 'No login required.'],
        [[B('RESUB')], [B('REVIEW', 'Under Review · original round')], 'Resume review', 'Academic', [], [], 'New documents are tagged NEW.'],
      ]],
      ['Offer approval', [
        [[B('APPROVAL')], [B('OFFER_GRANTED')], 'Grant offer', 'Operation', ['Offer letter (file)', 'Official intake'], ['Sale'], ''],
        [[B('APPROVAL')], [B('REJECTED')], 'Reject application', 'Operation', ['Reason', 'Confirmation dialog'], ['Sale', 'Applicant email'], 'Application closed.'],
      ]],
      ['Offer sent and response', [
        [[B('OFFER_GRANTED')], [B('OFFER_SENT')], 'Send offer email', 'Assigned Sale', ['Confirmation dialog'], ['Applicant email'], 'Call the lead before sending.'],
        [[B('OFFER_SENT'), B('REVISION_REJECTED')], [B('OFFER_ACCEPTED')], 'Applicant accepts', 'Assigned Sale', ['Confirmation dialog'], ['Operation', 'Academic'], 'Application closed.'],
        [[B('OFFER_SENT'), B('REVISION_REJECTED')], [B('OFFER_REJECTED')], 'Applicant declines', 'Assigned Sale', ['1 of 9 reasons'], ['Operation', 'Academic'], 'Application closed.'],
      ]],
      [`Offer revision · max ${CONFIG.maxOfferRevisions} times`, [
        [[B('OFFER_SENT')], [B('REVISE', 'Revise · Offer')], 'Request revision', 'Assigned Sale', ['Request details', 'Revisions remaining'], ['Operation', 'Academic'], 'Supporting evidence is optional.'],
        [[B('REVISE', 'Revise · Offer')], [B('OFFER_GRANTED')], 'Approve', 'Operation', ['New offer letter'], ['Sale', 'Academic'], 'Sale resends the offer email.'],
        [[B('REVISE', 'Revise · Offer')], [B('REVISION_REJECTED')], 'Decline', 'Operation', ['Confirmation dialog'], ['Sale', 'Academic'], 'Original offer stays.'],
      ]],
      ['Admin', [
        [['Any'], ['Any'], 'Change status', 'Admin', ['Confirmation dialog'], [], 'Including closed applications. Reason is optional.'],
      ]],
    ];
    const roleKey = who => who.startsWith('Assigned Sale') ? 'Sale' : who;
    const ROLES_F = ['Academic', 'Operation', 'Sale', 'Applicant', 'Admin'];
    const rf = ui.wfRole || '';
    const tags = (list, cls) => list.length ? list.map(x => `<span class="trt-tag ${cls}${x === 'Applicant email' ? ' mail' : ''}">${esc(x)}</span>`).join('') : '<span class="muted">—</span>';
    const groups = TR.map(([g, rows]) => [g, rows.filter(r => !rf || roleKey(r[3]) === rf)]).filter(([, rows]) => rows.length);
    const trTable = `<div class="trt-filter" role="group" aria-label="Filter by role"><span class="small muted">Role:</span>${['', ...ROLES_F].map(k => `<button class="btn sm${rf === k ? ' on' : ''}" data-act="wfRole" data-k="${k}" aria-pressed="${rf === k}">${k || 'All'}</button>`).join('')}</div>
      <table class="trt"><caption class="sr">Status transition table${rf ? ', filtered by ' + rf : ''}</caption>
        <colgroup><col class="c-move"><col class="c-act"><col class="c-req"><col class="c-noti"></colgroup>
        <thead><tr><th scope="col">Status change</th><th scope="col">Action · role</th><th scope="col">Required</th><th scope="col">Notifies</th></tr></thead>
        ${groups.map(([g, rows]) => `<tbody><tr class="trt-g"><th scope="rowgroup" colspan="4">${esc(g)}</th></tr>${rows.map(([from, to, act, who, req, noti, note]) => `<tr>
          <td><div class="trt-move"><span class="trt-from">${from.join('<span class="trt-or">or</span>')}</span><span class="trt-ar" aria-hidden="true">↓</span><span class="sr">to</span><span>${to.join('')}</span></div></td>
          <td><b>${act}</b><div class="trt-who">${esc(who)}</div>${note ? `<div class="trt-note">${note}</div>` : ''}</td>
          <td><div class="trt-tags">${tags(req, 'req')}</div></td>
          <td><div class="trt-tags">${tags(noti, 'noti')}</div></td></tr>`).join('')}</tbody>`).join('')}
      </table>`;
    return `<h1>Workflow & rules</h1><p class="muted" style="margin:4px 0 20px">The logic the CRM runs on: workflow and permissions follow the MBA Admissions CMS, plus CRM-specific rules. Applies equally to every brand.</p>
      <div class="card" style="margin-bottom:16px"><div class="card-h"><h2>Workflow diagram</h2></div><div class="card-b">${flow}</div></div>
      <div class="card" style="margin-bottom:16px"><div class="card-h"><h2>Status transition table</h2><span class="small muted">Each row: previous status ↓ next status</span></div><div class="card-b">${trTable}</div></div>
      <div class="cols2">
        <div class="card"><div class="card-h"><h2>Permissions by role</h2></div><div class="card-b"><ul class="rules">
          <li><b>Everyone</b> can view all applications. <b>Sale</b> can only act on leads assigned to them.</li>
          <li><b>Sale</b>: sends the offer email (Offer Sent), records Accepted / Rejected, requests an offer revision. Can download documents of assigned leads once review has started. Sees only the last 4 digits of the ID number.</li>
          <li><b>Academic</b>: starts the review, schedules interviews, records Pass / Fail for 3 rounds, validates documents, requests documents. Is notified of offer revisions and offer results.</li>
          <li><b>Operation</b>: grants or rejects offers (uploads the offer letter), decides on offer revision requests. Sees only the last 4 digits of the ID number.</li>
          <li><b>Admin</b>: changes any status and the Assigned Sale; views settings.</li>
          <li><b>Assign Sale</b>: Admin, Academic, Operation (except closed applications). <b>Internal notes</b>: every role except Sale.</li>
        </ul></div></div>
        <div class="card"><div class="card-h"><h2>General rules</h2></div><div class="card-b"><ul class="rules">
          <li><b>One shared portal for all brands</b> (${Object.values(BRANDS).map(b => esc(b.name)).join(', ')}). Each account only sees, is notified of and acts on applications of its assigned brands; Admin sees all brands. Application codes are prefixed by brand (${Object.values(BRANDS).map(b => b.prefix).join(', ')}). Emails, upload links and offer letters carry the brand’s name and logo.</li>
          <li>Applications are created by the application form and synced into the CRM. Nobody creates or edits application data in the CRM.</li>
          <li>Only <b>Fail</b> and <b>rejecting an application</b> require a reason; other notes are optional. Declining an offer requires choosing a standard reason.</li>
          <li>Every action is logged in the application’s History; irreversible actions have a confirmation dialog.</li>
          <li>SLA (working days): New ${CONFIG.sla.NEW} · R1 ${CONFIG.sla.R1} · schedule R2 ${CONFIG.sla.R2} · R3 ${CONFIG.sla.R3} · approval ${CONFIG.sla.APPROVAL} · Sale sends offer ${CONFIG.sla.OFFER_GRANTED} · offer revision decision ${CONFIG.sla.REVISE_OFFER}.</li>
          <li>Notifications in the CRM (bell) go by role or assignee; applicant emails at these milestones: application received, document request, interview invitation, result, offer.</li>
        </ul></div></div>
      </div>`;
  }
  function calendarPage() {
    const waiting = pool().filter(a => a.task === 'REVIEW' && a.sub === 'R2' && !a.interview);
    const upcoming = pool().filter(a => a.interview && a.task === 'REVIEW' && a.sub === 'R2').sort((x, y) => new Date(x.interview.at) - new Date(y.interview.at));
    const days = {};
    upcoming.forEach(a => { const k = fD(a.interview.at); (days[k] = days[k] || []).push(a); });
    const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return `<h1>Interview calendar · Round 2</h1><p class="muted" style="margin:4px 0 20px">Academic schedules the interview before recording the Round 2 result.</p>
      <div class="two">
        <div class="card"><div class="card-h"><h2>Awaiting schedule</h2><span class="chip review">${waiting.length}</span></div>
          ${waiting.length ? waiting.map(a => `<div class="item"><div class="row"><b>${esc(a.name)}</b><span class="spacer"></span>${slaCell(a)}</div><p class="small muted">${a.code} · ${esc(CONFIG.intakes[a.intake])}</p>
            <div class="row" style="margin-top:6px"><a class="btn sm" href="#/app/${a.code}">Open application</a><button class="btn sm primary" data-act="schedule" data-code="${a.code}">Schedule</button></div></div>`).join('') : '<div class="empty">No applications awaiting scheduling.</div>'}</div>
        <div class="card"><div class="card-h"><h2>Scheduled</h2></div>
          ${Object.keys(days).length ? Object.entries(days).map(([k, list]) => `<div class="day-h">${DOW[new Date(list[0].interview.at).getDay()]}, ${k}${k === fD(TODAY.toISOString()) ? ' · Today' : ''}</div>${list.map(a => `<a class="slot" href="#/app/${a.code}"><span class="time">${fT(a.interview.at)}<span class="small muted" style="display:block;font-weight:400">${a.interview.dur} min</span></span>
            <span><b>${esc(a.name)}</b> <span class="small muted">${a.code}</span><span class="small" style="display:block">${a.interview.mode === 'online' ? 'Online' : 'In person'} · ${esc(a.interview.place)}</span><span class="small muted" style="display:block">${esc(a.interview.who)}</span></span>
            <span>${tchip('c-review', 'Awaiting result')}</span></a>`).join('')}`).join('') : '<div class="empty">No interviews scheduled.</div>'}</div>
      </div>`;
  }
  const SLA_LABEL = { NEW: 'New → start review', R1: 'Round 1', R2: 'Schedule Round 2', R3: 'Round 3', APPROVAL: 'Operation approval', OFFER_GRANTED: 'Sale sends offer', REVISE_OFFER: 'Offer revision decision', RESUB: 'Resume review after documents' };
  const LIMITS = [
    ['linkDays', 'Document upload link validity', 'days', 1, 30],
    ['remindBeforeDays', 'Remind applicant before the link expires', 'days', 0, 29],
    ['maxDocRevisions', 'Max document requests per application', 'times', 0, 10],
    ['maxOfferRevisions', 'Max offer revisions per application', 'times', 0, 3],
  ];
  function configPage() {
    const num = (id, label, unit, v, min, max, step) => `<label class="field cf-num" for="${id}"><span>${label}</span><span class="cf-in"><span class="numstep"><button type="button" class="st-btn" data-act="step" data-id="${id}" data-d="-1" aria-label="Decrease ${label}" ${v <= min ? 'disabled' : ''}>−</button><input type="number" id="${id}" value="${esc(v)}" min="${min}" max="${max}" step="${step || 1}" inputmode="numeric"><button type="button" class="st-btn" data-act="step" data-id="${id}" data-d="1" aria-label="Increase ${label}" ${v >= max ? 'disabled' : ''}>+</button></span><em>${unit}</em></span></label>`;
    const staff = Object.entries(USERS).filter(([, u]) => u.role !== 'admin');
    const last = (S.configLog || []).slice(-1)[0];
    return `<div class="row" style="align-items:flex-end"><div><h1>Settings</h1><p class="muted" style="margin-top:4px">Admin edits these directly, no code changes needed. Changes apply as soon as they are saved.</p></div><span class="spacer"></span><p class="small muted">${last ? `Last saved ${fDT(last.at)} · ${esc(uname(last.by))}` : 'Using default settings'}</p></div>
      <form class="cf" data-form="config" novalidate>
      <div class="cf-err" id="cf-err" role="alert" tabindex="-1"></div>
      <div class="card" style="margin:16px 0"><div class="card-h"><h2>Brands and accounts</h2><span class="small muted">Tick the brands each account can view and act on. Admin always sees all brands.</span></div>
        <div class="card-b" style="overflow-x:auto"><table class="cf-tbl"><caption class="sr">Brand assignment per account</caption><thead><tr><th scope="col">Account</th>${Object.entries(BRANDS).map(([k, b]) => `<th scope="col"><span class="chip ${b.tone}">${esc(b.name)}</span><span class="cf-sub">${b.prefix}${b.noYear ? '' : '26'}-0001 · ${S.apps.filter(a => a.brand === k).length} applications</span></th>`).join('')}</tr></thead><tbody>
          ${staff.map(([id, u]) => `<tr><th scope="row"><b>${esc(u.name)}</b><span class="cf-sub">${ROLE[u.role]} · ${esc(u.email)}</span></th>${Object.entries(BRANDS).map(([k, b]) => `<td><label class="cf-chk"><input type="checkbox" name="cf-b-${id}" value="${k}" ${u.brands.includes(k) ? 'checked' : ''}><span class="sr">${esc(u.name)} assigned to ${esc(b.name)}</span></label></td>`).join('')}</tr>`).join('')}
        </tbody></table></div></div>
      <div class="cols2">
        <div class="card"><div class="card-h"><h2>SLA</h2><span class="small muted">Working days, 1 to 30</span></div><div class="card-b grid2">${Object.entries(SLA_LABEL).map(([k, l]) => num(`cf-sla-${k}`, l, 'days', CONFIG.sla[k], 1, 30)).join('')}</div></div>
        <div class="card"><div class="card-h"><h2>9 offer decline reasons</h2><span class="small muted">Edit the display name; the reason code stays the same for reports</span></div><div class="card-b stack">${Object.entries(OFFER_REASONS).map(([k, v]) => `<label class="field" for="cf-rs-${k}"><span>Reason · <span class="mono">${k}</span></span><input type="text" id="cf-rs-${k}" value="${esc(v)}" maxlength="80"></label>`).join('')}</div></div>
      </div>
      <div class="cf-bar"><button type="button" class="btn" data-act="resetConfig">Restore defaults</button><span class="spacer"></span><button type="submit" class="btn primary">Save settings</button></div>
      </form>`;
  }
  function readConfig() {
    const errs = [], bad = id => { const el = $('#' + id); if (el) el.setAttribute('aria-invalid', 'true'); };
    $$('.cf [aria-invalid]').forEach(el => el.removeAttribute('aria-invalid'));
    const n = (id, label, min, max, int) => {
      const raw = ($('#' + id).value || '').trim(), v = Number(raw);
      if (raw === '' || Number.isNaN(v) || v < min || v > max || (int && !Number.isInteger(v))) { errs.push([id, `${label}: enter ${int ? 'a whole number ' : 'a number '}from ${min} to ${max}.`]); bad(id); }
      return v;
    };
    const c = { sla: {}, brands: {}, reasons: {} };
    Object.entries(SLA_LABEL).forEach(([k, l]) => { c.sla[k] = n(`cf-sla-${k}`, `SLA ${l}`, 1, 30, true); });
    LIMITS.forEach(([k]) => { c[k] = CONFIG[k]; });
    Object.keys(OFFER_REASONS).forEach(k => { const v = $(`#cf-rs-${k}`).value.trim(); if (!v) { errs.push([`cf-rs-${k}`, `Reason ${k}: cannot be empty.`]); bad(`cf-rs-${k}`); } c.reasons[k] = v; });
    Object.entries(USERS).forEach(([id, u]) => {
      if (u.role === 'admin') { c.brands[id] = Object.keys(BRANDS); return; }
      const list = $$(`input[name="cf-b-${id}"]`).filter(x => x.checked).map(x => x.value);
      if (!list.length) errs.push([`cf-b-${id}`, `${u.name}: at least 1 brand is required.`]);
      if (u.role === 'sale') u.brands.filter(b => !list.includes(b)).forEach(b => {
        const open = S.apps.filter(a => a.brand === b && a.sale === id && !isClosed(a)).length;
        if (open) errs.push([`cf-b-${id}`, `${u.name} is assigned ${open} open ${BRANDS[b].name} applications. Assign another Sale to these applications before removing the brand.`]);
      });
      c.brands[id] = list;
    });
    return { c, errs };
  }
  function configChanges(c) {
    const out = [];
    Object.entries(SLA_LABEL).forEach(([k, l]) => { if (c.sla[k] !== CONFIG.sla[k]) out.push(`SLA ${l}: ${CONFIG.sla[k]} → <b>${c.sla[k]}</b> days`); });
    Object.entries(USERS).forEach(([id, u]) => {
      if (u.role === 'admin') return;
      const add = c.brands[id].filter(b => !u.brands.includes(b)), rm = u.brands.filter(b => !c.brands[id].includes(b));
      if (add.length) out.push(`${esc(u.name)}: added <b>${add.map(b => esc(BRANDS[b].name)).join(', ')}</b>`);
      if (rm.length) out.push(`${esc(u.name)}: removed <b>${rm.map(b => esc(BRANDS[b].name)).join(', ')}</b>`);
    });
    Object.entries(OFFER_REASONS).forEach(([k, v]) => { if (c.reasons[k] !== v) out.push(`Reason ${k}: “${esc(v)}” → <b>“${esc(c.reasons[k])}”</b>`); });
    return out;
  }
  function syncStepper(inp) {
    const w = inp.closest('.numstep'); if (!w) return;
    const v = Number(inp.value), [dn, up] = w.querySelectorAll('.st-btn');
    dn.disabled = inp.value !== '' && v <= Number(inp.min); up.disabled = inp.value !== '' && v >= Number(inp.max);
  }
  document.addEventListener('input', e => { if (e.target.matches && e.target.matches('.numstep input')) syncStepper(e.target); });
  function showConfigErrors(errs) {
    const box = $('#cf-err');
    box.innerHTML = `<b>Not saved: ${errs.length} error(s)</b><ul>${errs.map(([id, m]) => `<li><a href="#${id}" data-act="focusField" data-id="${id}">${esc(m)}</a></li>`).join('')}</ul>`;
    box.classList.add('on'); box.focus();
  }

  function applicantPage(token) {
    let a = null, r = null;
    (S.apps || []).forEach(x => x.revisions.forEach(y => { if (y.token === token) { a = x; r = y; } }));
    const wrap = inner => `<div class="pub"><p class="demo-bar"><a href="#/list">← Back to CRM</a> · <span class="muted">This is the page the applicant receives by email (no login required).</span></p><main class="pub-wrap" id="main" tabindex="-1">
      <div class="pub-banner ${a ? brandOf(a).tone : ''}">${a ? `<img src="${brandOf(a).logo}" alt="${esc(brandOf(a).name)}">` : ''}<div><b>${a ? esc(brandOf(a).full) : 'Admissions Office'}</b><div class="small" style="opacity:.8">Supplementary documents</div></div></div><div class="card">${inner}</div></main></div>`;
    if (!r) return wrap('<h1>Invalid link</h1><p>This link does not exist. Please contact the Admissions Office that emailed you.</p>');
    if (r.status === 'done') return wrap(`<h1>Documents received</h1><p>Thank you. We received your supplementary documents for application <b>${a.code}</b> at ${fDT(r.doneAt)}. This link has already been used.</p>`);
    if (r.status === 'revoked') return wrap('<h1>Link no longer valid</h1><p>The Admissions Office has sent you a new link. Please use the link in the most recent email.</p>');
    if (revExpired(r) || r.status === 'expired') return wrap(`<h1>Link expired</h1><p>The upload link for application <b>${a.code}</b> expired on ${fD(r.expires)}. Please contact the ${esc(brandOf(a).full)} Admissions Office to get a new link.</p>`);
    return wrap(`<h1>Supplementary documents for ${a.code}</h1><p>Hello <b>${esc(a.name)}</b>. The Admissions Office needs you to provide the documents below to continue reviewing your application.</p>
      <p class="small muted" style="margin:6px 0 16px">Deadline: <b>${fDT(r.expires)}</b> · Max 10 MB per file · Zip files are not accepted.</p>
      ${r.msg ? `<div class="note" style="margin-bottom:16px">${esc(r.msg)}</div>` : ''}
      ${r.items.map(it => `<div class="up"><b>${it.code} · ${esc(docOf(it.code).label)}</b>${it.reason ? `<div class="why">${esc(it.reason)}</div>` : ''}<div><input type="file" data-up="${it.code}" accept="${it.code === 'U01' ? '.jpg,.jpeg,.png' : ['U02', 'U06', 'U08'].includes(it.code) ? '.pdf' : '.pdf,.jpg,.jpeg'}" aria-label="Upload ${esc(docOf(it.code).label)}"></div></div>`).join('')}
      <p class="err" id="pub-err" role="alert" style="margin-top:12px"></p>
      <div class="row" style="margin-top:16px"><span class="spacer"></span><button class="btn primary" data-act="pubSubmit" data-token="${r.token}" style="min-height:44px;padding:10px 24px">Submit documents</button></div>`);
  }

  // ---------------------------------------------------------------- thao tác
  const commit = (msg) => { save(); render(); if (msg) toast(msg); };
  const resVal = () => { const r = $('input[name="res"]:checked'); return r ? r.value : ''; };
  const ACT = {
    resetConfig() { confirmBox('Restore defaults', 'Reset the account brands, SLA and the 9 offer rejection reasons to their default values?', 'Restore', () => { S.config = null; applyConfig(null); (S.configLog = S.configLog || []).push({ at: now(), by: me(), reset: true }); toast('Default settings restored'); }); },
    step(el) {
      const inp = $('#' + el.dataset.id); if (!inp) return;
      const st = Number(inp.step) || 1, mn = Number(inp.min), mx = Number(inp.max);
      const cur = Number(inp.value) || 0, v = Math.min(mx, Math.max(mn, cur + st * Number(el.dataset.d)));
      inp.value = v; inp.removeAttribute('aria-invalid'); syncStepper(inp);
    },
    focusField(el) { const f = $('#' + el.dataset.id) || $(`[name="${el.dataset.id}"]`); if (f) f.focus(); },
    reset() { if (!confirm('Discard all changes and reload the sample data?')) return; seed(); applyConfig(null); ui.draft = {}; save(); location.hash = '#/list'; render(); toast('Sample data reloaded'); },
    logout() { ui.menu = false; sessionUser = null; try { localStorage.removeItem(SESSION); } catch (e) { /* ignore */ } ui.login = { email: '', pw: '', err: '' }; render(); },
    quickLogin(el) { login(el.dataset.id); },
    menu() { ui.menu = !ui.menu; ui.bell = false; render(); const f = ui.menu ? $('#sidenav a.on, #sidenav a') : $('[data-act="menu"]'); if (f) f.focus(); },
    bell() { ui.menu = false; ui.bell = !ui.bell; render(); const b = $('[data-act="bell"]'); if (b) b.focus(); },
    readAll() { myNotifs().forEach(n => { n.read = true; }); commit(); ui.bell = true; },
    notif(el) { const n = S.notifs.find(x => x.id === el.dataset.id); if (n) { n.read = true; save(); } ui.bell = false; location.hash = `#/app/${n.code}`; },
    wfRole(el) { ui.wfRole = el.dataset.k; render(); const b = $(`[data-act="wfRole"][data-k="${el.dataset.k}"]`); if (b) b.focus(); },
    pipe(el) { const k = el.dataset.k; ui.task = ui.task === k ? '' : k; ui.view = 'all'; render(); const b = $(`.pipe [data-k="${k}"]`); if (b) b.focus(); },
    kpi(el) { const t = el.dataset.task; ui.task = ui.task === t ? '' : t; ui.view = 'all'; render(); const b = $(`.pcol[data-task="${t}"]`); if (b) b.focus(); },
    view(el) { ui.view = el.dataset.k; render(); $(`[data-act="view"][data-k="${ui.view}"]`).focus(); },
    logF(el) { ui.logF = el.dataset.k; render(); const b = $(`[data-act="logF"][data-k="${el.dataset.k}"]`); if (b) b.focus(); },
    tab(el) { ui.tab = el.dataset.k; render(); $(`#tab-${ui.tab}`).focus(); },
    skip() { $('#main').focus(); },
    export() { toast('Prototype: export to Excel using the current filters. ID numbers are masked for your current role.'); },
    reveal(el, a) { ui.reveal = a.code; a.audit.push({ at: now(), by: me(), action: 'Viewed full P08 (ID/passport number)' }); commit(); },
    preview(el, a) {
      if (el.getAttribute('aria-disabled') === 'true') { toast(role() === 'sale' && a.sale !== me() ? 'You can only download documents of your assigned leads.' : 'Documents can only be downloaded after Academic starts the review.'); return; }
      a.audit.push({ at: now(), by: me(), action: `Viewed document ${el.dataset.f}` }); save();
      modal({ title: esc(el.dataset.f), body: '<div class="note" style="height:280px;display:grid;place-items:center;text-align:center"><p class="small muted">File preview (prototype). The signed URL expires after 5 minutes.</p></div>', cancel: 'Close' });
    },

    start(el, a) { confirmBox('Start review', `Move <b>${a.code}</b> to Under Review · Round 1. The Assigned Sale will be notified and documents become downloadable.`, 'Start review', () => { startReview(a); toast('Review started · Round 1'); }); },
    saveResult(el, a) {
      const round = el.dataset.round, n = roundNo(round), res = resVal(), note = $('#res-note').value.trim(), err = $('#res-err');
      if (!res) { err.textContent = 'Choose Pass or Fail.'; return; }
      if (res === 'fail' && note.length < 10) { err.textContent = 'Fail needs a reason (at least 10 characters).'; return; }
      if (res === 'fail') { confirmBox(`Fail Round ${n}`, `Application <b>${a.code}</b> will move to <b>Application Rejected</b> immediately. Only Admin can change it back. The Assigned Sale will be notified to call the lead.`, 'Confirm Fail', () => { recordRound(a, n, 'fail', note); toast('Moved to Application Rejected'); }, true); return; }
      recordRound(a, n, 'pass', note); a.newDocs = [];
      commit(n < 3 ? `Pass → Round ${n + 1}` : 'Pass Round 3 → Waiting for Approval. Operation has been notified.');
    },
    schedule(el, a) { scheduleModal(a); },
    original(el, a) {
      const d = el.dataset.doc;
      modal({ title: `Original check ${d} – ${docOf(d).label}`, body: `<div class="stack"><div class="grid2"><label class="field"><span>Check date</span><input type="date" id="or-d" value="2026-11-17"></label>
        <label class="field"><span>Method</span><select id="or-m"><option>In person at PSO</option><option>At the interview</option><option>Notarized copy sent by post</option></select></label></div>
        <label class="field"><span>Does the original match the uploaded file?</span><select id="or-x"><option value="1">Match</option><option value="0">No match</option></select></label></div>`,
        onOk: m => { const match = val(m, '#or-x') === '1'; a.originals[d] = { at: new Date(val(m, '#or-d') + 'T10:00:00').toISOString(), method: val(m, '#or-m'), by: me(), match }; if (!match) a.checks[d] = 'bad'; hist(a, `Original check ${d}: ${match ? 'match' : 'NO match'}.`); toast('Original check recorded'); } });
    },
    reviseDocs(el, a) { docsModal(a); },
    resend(el, a) { docsModal(a, openRev(a)); },
    failExpired(el, a) {
      const r = openRev(a), n = roundNo(r.origin);
      modal({ title: 'Mark as Fail: documents not provided', body: `<div class="stack"><p>The upload link expired on ${fD(r.expires)}. The application will move to <b>Application Rejected · Round ${n}</b>.</p><label class="field"><span>Reason (required)</span><textarea id="fe-n">The applicant did not provide the requested documents in time.</textarea></label></div>`,
        ok: 'Mark as Fail', okClass: 'danger', onOk: m => { const note = val(m, '#fe-n'); if (note.length < 10) return 'Reason must be at least 10 characters.'; r.status = 'expired'; recordRound(a, n, 'fail', note); toast('Moved to Application Rejected'); } });
    },
    resume(el, a) { resumeReview(a); commit('Review resumed'); },
    sampleFile(el, a) { const k = el.dataset.k; ui.draft[a.code + k] = k === 'proof' ? { name: 'proof.png', size: 284000 } : { name: `${a.code}_Offer_v${a.offers.length + 1}.pdf`, size: 246000 }; render(); },
    clearFile(el, a) { delete ui.draft[a.code + el.dataset.k]; render(); },
    grant(el, a) {
      const file = ui.draft[a.code + 'offer'], intake = $('#of-intake').value, hb = true, note = $('#of-note').value.trim();
      if (!file) { $('#of-err').textContent = 'Upload the offer letter first.'; return; }
      if (!intake) { $('#of-err').textContent = 'Choose the official intake.'; return; }
      confirmBox('Grant offer', `Grant an offer to <b>${esc(a.name)}</b> · ${esc(CONFIG.intakes[intake])}. The Assigned Sale will be notified to send the offer email.`, 'Grant offer', () => { grantOffer(a, { file, hb, intake, note }); delete ui.draft[a.code + 'offer']; toast('Offer granted → Offer Granted'); });
    },
    rejectFinal(el, a) {
      const note = $('#of-note').value.trim();
      if (note.length < 10) { $('#of-err').textContent = 'Enter the rejection reason (at least 10 characters).'; return; }
      confirmBox('Reject application', `Application <b>${a.code}</b> will move to <b>Application Rejected</b>. Only Admin can change it back.`, 'Reject application', () => { rejectFinal(a, note); toast('Moved to Application Rejected'); }, true);
    },
    sendOffer(el, a) {
      const o = latestOffer(a);
      modal({ title: 'Send offer email to applicant', wide: true, body: `<div class="stack"><p class="small muted">Call the lead first. Click Send and the CRM will email the offer letter and move the application to Offer Sent.</p><dl class="kv small"><dt>To</dt><dd>${esc(a.email)}</dd><dt>Cc</dt><dd>Admission mailbox</dd><dt>Subject</dt><dd>${mtag(a)} Offer letter – ${a.code}</dd><dt>Attachment</dt><dd>${esc(o.file.name)}</dd></dl>${letter(a, o)}</div>`,
        ok: 'Send offer email', onOk: () => { sendOffer(a); toast('Offer sent → Offer Sent'); } });
    },
    accept(el, a) { confirmBox('Applicant accepts offer', `Record that <b>${esc(a.name)}</b> accepted the offer. The application will be closed and locked.`, 'Confirm acceptance', () => { acceptOffer(a, ''); toast('Offer Accepted recorded'); }); },
    rejectOffer(el, a) {
      modal({ title: 'Applicant rejects offer', body: `<div class="stack"><label class="field"><span>Reason (required)</span><select id="ro-r"><option value="">Choose a reason…</option>${Object.entries(OFFER_REASONS).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label><label class="field"><span>Note <span class="muted">(optional)</span></span><textarea id="ro-n"></textarea></label><p class="small muted">The application will be closed and locked. Operation and Academic will be notified.</p></div>`,
        ok: 'Confirm rejection', okClass: 'danger', onOk: m => { const r = val(m, '#ro-r'); if (!r) return 'Choose a rejection reason.'; rejectOffer(a, r, val(m, '#ro-n')); toast('Offer Rejected recorded'); } });
    },
    requestRevise(el, a) {
      const note = $('#rv-note').value.trim();
      if (note.length < 5) { $('#rv-err').textContent = 'Describe what the applicant asks for.'; return; }
      confirmBox('Request offer revision', `Send the request to Operation for a decision. Each application is limited to ${CONFIG.maxOfferRevisions} revision(s).`, 'Send request', () => { requestOfferRevise(a, note, ui.draft[a.code + 'proof']); delete ui.draft[a.code + 'proof']; toast('Request sent → Waiting for Revise · Offer'); });
    },
    reviseApprove(el, a) {
      const file = ui.draft[a.code + 'offer']; if (!file) return;
      confirmBox('Approve offer revision', `Grant offer v${a.offers.length + 1} to <b>${esc(a.name)}</b>. Sale will resend the offer email.`, 'Approve', () => { decideRevise(a, true, $('#dr-note') ? $('#dr-note').value.trim() : '', file); delete ui.draft[a.code + 'offer']; toast('Approved → Offer Granted'); });
    },
    reviseDecline(el, a) {
      const note = $('#dr-note') ? $('#dr-note').value.trim() : '';
      confirmBox('Decline offer revision', 'The existing offer stays unchanged. The application moves to Revision Rejected and Sale records the applicant’s final answer.', 'Keep existing offer', () => { decideRevise(a, false, note, null); toast('Moved to Revision Rejected'); });
    },
    adminStatus(el, a) {
      const [task, sub] = $('#ad-st').value.split(':'), note = $('#ad-note').value.trim();
      if (task === a.task && (sub || null) === a.sub) { toast('Status unchanged.'); return; }
      confirmBox('Admin status change', `Change <b>${a.code}</b> to <b>${esc(TASKS[task].label)}${sub && TASKS[task].subs ? ' · ' + esc(TASKS[task].subs[sub]) : ''}</b>.`, 'Apply', () => { overrideStatus(a, task, sub, note); toast('Status changed'); });
    },
    addNote(el, a) { const t = $('#lognote').value.trim(); if (!t) return; hist(a, t, { kind: 'note' }); commit('Note added'); },
    letter(el, a) { const o = a.offers.find(x => String(x.v) === el.dataset.v); modal({ title: `Offer letter v${o.v}`, wide: true, body: letter(a, o), cancel: 'Close' }); },
  };
  function letter(a, o) {
    return `<div class="letter ${brandOf(a).tone}"><div class="lh"><img src="${brandOf(a).logo}" alt="${esc(brandOf(a).name)}"><span class="small muted">${a.code} · ${esc(o.file.name)}</span></div>
      <p>Dear <b>${esc(a.name)}</b>,</p><p>Congratulations on your admission to the <b>${esc(brandOf(a).full)}</b> programme, intake <b>${esc(CONFIG.intakes[o.intake] || '—')}</b>.</p>
      <p>You have been awarded the <b>${esc(brandOf(a).name)} scholarship</b>.</p>
      <p class="small muted" style="margin-top:16px">Preview of the letter content uploaded by Operation (prototype).</p></div>`;
  }
  function docsModal(a, replacing) {
    const pre = replacing ? replacing.items.map(i => i.code) : a.sub === 'R3' ? DOCS.filter(d => d.required && a.checks[d.code] && a.checks[d.code] !== 'ok').map(d => d.code) : DOCS.filter(d => d.required && !(a.docs[d.code] || []).length).map(d => d.code);
    const reasonOf = c => replacing ? (replacing.items.find(i => i.code === c) || {}).reason || '' : (a.checkNotes[c] || '');
    modal({ title: replacing ? 'Resend upload link' : 'Request documents', wide: true,
      body: `<div class="stack">${replacing ? '<div class="note warn small">The old link stops working as soon as the new link is sent.</div>' : ''}
        <fieldset style="border:0;padding:0;margin:0"><legend class="eyebrow">Documents the applicant must upload (only these slots will be opened)</legend>
        ${DOCS.map(d => `<div class="chk-row" style="grid-template-columns:220px 1fr"><label class="check"><input type="checkbox" class="rv-c" value="${d.code}" ${pre.includes(d.code) ? 'checked' : ''}><span><b>${d.code}</b> ${esc(d.label)}</span></label><input type="text" class="rv-r" data-c="${d.code}" aria-label="Reason for ${d.code}, shown to the applicant" placeholder="Reason shown to the applicant (optional)" value="${esc(reasonOf(d.code))}"></div>`).join('')}</fieldset>
        <label class="field"><span>General message</span><textarea id="rv-m">${esc(replacing ? replacing.msg : '')}</textarea></label>
        <p class="small muted">The link needs no login and expires after ${CONFIG.linkDays} days (${fD(addDays(now(), CONFIG.linkDays))}); a reminder is sent ${CONFIG.remindBeforeDays} days before. Maximum ${CONFIG.maxDocRevisions} per application.</p></div>`,
      ok: 'Send link to applicant',
      onOk: m => {
        const items = $$('.rv-c', m).filter(c => c.checked).map(c => ({ code: c.value, reason: $(`.rv-r[data-c="${c.value}"]`, m).value.trim() }));
        if (!items.length) return 'Select at least 1 document.';
        requestDocs(a, items, val(m, '#rv-m'), replacing);
        toast(replacing ? 'Link resent' : 'Request sent → Waiting for Revise · Documents');
      } });
  }
  function scheduleModal(a) {
    const iv = a.interview, d = iv ? new Date(iv.at) : null;
    modal({ title: iv ? 'Reschedule interview' : 'Schedule interview – Round 2', wide: true,
      body: `<div class="two" style="grid-template-columns:1fr 240px"><div class="stack">
          <div class="grid2"><label class="field"><span>Date</span><input type="date" id="sc-d" value="${d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : '2026-11-21'}"></label>
          <label class="field"><span>Start time</span><input type="time" id="sc-t" value="${d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '09:00'}"></label></div>
          <div class="grid2"><label class="field"><span>Interviewer</span><input type="text" id="sc-w" value="${esc(iv ? iv.who : uname(me()))}"></label>
          <label class="field"><span>Format</span><select id="sc-m"><option value="online" ${!iv || iv.mode === 'online' ? 'selected' : ''}>Online</option><option value="offline" ${iv && iv.mode === 'offline' ? 'selected' : ''}>In person</option></select></label></div>
          <label class="field"><span>Meeting link / location</span><input type="text" id="sc-p" value="${esc(iv ? iv.place : 'https://meet.google.com/')}"></label>
        </div><div><span class="eyebrow">Applicant availability (Q10)</span>${availGrid(a)}<p class="small muted" style="margin-top:12px">The invitation is sent to the applicant with an .ics file.</p></div></div>`,
      ok: iv ? 'Save new schedule' : 'Save schedule and send invitation',
      onOk: m => {
        const date = val(m, '#sc-d'), time = val(m, '#sc-t'), who = val(m, '#sc-w'), place = val(m, '#sc-p');
        if (!date || !time) return 'Choose a date and time.';
        if (!who) return 'Enter the interviewer.';
        if (!place) return 'Enter a meeting link or location.';
        saveSchedule(a, { at: new Date(`${date}T${time}:00`).toISOString(), dur: 45, mode: val(m, '#sc-m'), place, who });
        toast(iv ? 'Schedule changed' : 'Schedule saved, invitation sent');
      } });
  }
  function pubSubmit(el) {
    let a = null, r = null;
    S.apps.forEach(x => x.revisions.forEach(y => { if (y.token === el.dataset.token) { a = x; r = y; } }));
    const inputs = $$('[data-up]');
    const missing = inputs.filter(i => !i.files.length);
    if (missing.length) { $('#pub-err').textContent = `Please choose a file for: ${missing.map(i => i.dataset.up).join(', ')}.`; return; }
    ACTOR = 'applicant';
    try { applicantSubmit(a, r, inputs.map(i => ({ code: i.dataset.up, name: i.files[0].name, size: i.files[0].size }))); } finally { ACTOR = null; }
    save(); render();
  }

  // ---------------------------------------------------------------- sự kiện
  document.addEventListener('click', e => {
    if (ui.bell && !e.target.closest('.bell')) { ui.bell = false; render(); }
    const go = e.target.closest('tr[data-go]');
    if (go && !e.target.closest('a,button')) { location.hash = `#/app/${go.dataset.go}`; return; }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    if (el.tagName === 'A') e.preventDefault();
    const act = el.dataset.act;
    if (act === 'pubSubmit') return pubSubmit(el);
    const [r, arg] = route();
    const a = el.dataset.code ? find(el.dataset.code) : r === 'app' ? find(arg) : null;
    if (ACT[act]) ACT[act](el, a);
  });
  document.addEventListener('submit', e => {
    if (e.target.dataset.form === 'config') {
      e.preventDefault();
      const { c, errs } = readConfig();
      if (errs.length) { showConfigErrors(errs); return; }
      $('#cf-err').classList.remove('on');
      const ch = configChanges(c);
      if (!ch.length) { toast('No changes to save'); return; }
      modal({ title: 'Save settings?', ok: 'Save settings', okClass: 'primary',
        body: `<p>${ch.length} change(s) will apply immediately to all users:</p><ul class="cf-diff">${ch.map(x => `<li>${x}</li>`).join('')}</ul>`,
        onOk: () => { S.config = c; applyConfig(c); (S.configLog = S.configLog || []).push({ at: now(), by: me() }); save(); render(); toast('Settings saved'); } });
      return;
    }
    if (e.target.dataset.form !== 'login') return;
    e.preventDefault();
    const email = $('#lg-email').value.trim().toLowerCase(), pw = $('#lg-pw').value;
    ui.login = { email, pw: '', err: '' };
    const id = Object.keys(USERS).find(k => USERS[k].email === email);
    if (!id || pw !== DEMO_PW) { ui.login.err = 'Incorrect email or password.'; render(); $('#lg-email').focus(); return; }
    login(id);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && ui.menu) { ui.menu = false; render(); const b = $('button[data-act="menu"]'); if (b) b.focus(); return; }
    if (e.key === 'Escape' && ui.bell) { ui.bell = false; render(); const b = $('[data-act="bell"]'); if (b) b.focus(); return; }
    const tab = e.target.closest && e.target.closest('[role="tab"]');
    if (tab && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
      e.preventDefault();
      const all = $$('[role="tab"]'), i = all.indexOf(tab);
      const n = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length;
      ui.tab = all[n].dataset.k; render(); $(`#tab-${ui.tab}`).focus();
    }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.name === 'res') { const f = $('.fail-only'); if (f) f.hidden = t.value !== 'fail'; return; }
    if (t.dataset.file) { const f = t.files[0]; const [, arg] = route(); if (f) { ui.draft[arg + t.dataset.file] = { name: f.name, size: f.size }; render(); } return; }
    const c = t.dataset.change; const [, arg] = route();
    if (c === 'brand') { ui.brand = t.value; ui.task = ''; render(); const b = $('[data-change="brand"]'); if (b) b.focus(); }
    else if (c === 'intake') { ui.intake = t.value; render(); }
    else if (c === 'check') { const a = find(arg); a.checks[t.dataset.doc] = t.value; if (t.value === 'ok') a.newDocs = a.newDocs.filter(x => x !== t.dataset.doc); save(); render(); }
    else if (c === 'assign') { const a = find(arg); assignSale(a, t.value); commit('Assigned Sale updated'); $('#assign').focus(); }
  });
  document.addEventListener('input', e => {
    if (e.target.dataset.input === 'q') {
      ui.q = e.target.value; const pos = e.target.selectionStart; render();
      const q = $('#q'); if (q) { q.focus(); q.setSelectionRange(pos, pos); }
    }
  });

  render();
})();
