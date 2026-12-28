/* CRM Tuyển sinh MBA — mô tả 3 form ứng tuyển mà CRM nhận hồ sơ.
 * Nguồn: western-mba-form/wmba-form.js, application-forms/src/pso-mba.js, application-forms/src/mba-talent.js (bản 28/12/2026).
 * Khi form đổi trường, tài liệu hoặc điều kiện thì chỉ sửa file này: tab Overview, Form, Documents,
 * yêu cầu bổ sung giấy tờ, bộ lọc và trang Workflow đều đọc từ đây.
 * Mã trường (P02, S01…) và mã giấy tờ (U01…) giữ nguyên như form. */
(function () {
  'use strict';

  // ---------------------------------------------------------------- lựa chọn (nhãn như trên form)
  const O = {
    P01: { male: 'Male', female: 'Female' },
    P06: { cccd: 'Citizen ID (CCCD)', passport: 'Passport' },
    level: { high_school: 'High school diploma', bachelor: 'Bachelor’s degree', master: 'Master’s degree', doctorate: 'Doctorate' },
    mode: { fulltime_vn: 'Full-time, in Vietnam', joint_vn: 'International joint programme in Vietnam', overseas: 'Studied entirely overseas' },
    status: { completed: 'Completed', awaiting: 'Awaiting graduation' },
    test: { ielts: 'IELTS Academic', toefl: 'TOEFL iBT', toefl_2026: 'TOEFL iBT (1–6, from 2026)', pte: 'PTE Academic', vstep: 'VSTEP', peic: 'PEIC Level 3', aptis: 'Aptis ESOL', eap: 'EAP issued by Western Sydney', exempt: 'Eligible for English exemption', none: 'Not yet taken', other: 'Other test' },
    rank: { staff: 'Staff', leader: 'Leader', team_leader: 'Team leader', manager: 'Manager', department_head: 'Department Head', director: 'Director', owner: 'Business owner', other: 'Other' },
    size: { lt50: 'Under 50 employees', '50-199': '50–199 employees', '200-999': '200–999 employees', '1000plus': '1,000+ employees' },
    industry: { banking_finance: 'Banking, finance & insurance', manufacturing: 'Manufacturing & industrial', retail_fmcg: 'Retail & FMCG', technology: 'Technology & telecoms', real_estate: 'Real estate & construction', logistics: 'Logistics & supply chain', healthcare: 'Healthcare & pharmaceuticals', professional: 'Consulting & professional services' },
    W02: { under_5_years: 'Under 5 years', '5_to_10_years': '5 to 10 years', over_10_years: 'Over 10 years' },
    W01: { employed: 'Employed', self: 'Self-employed / business owner', seeking: 'Looking for work', graduate: 'Recent graduate' },
    W06: { 0: 'No experience yet', lt2: 'Under 2 years', '2_5': '2 – 5 years', '5_10': '5 – 10 years', gt10: 'Over 10 years' },
    I02: { nominated: 'Nominated by a partner company', independent: 'Independent candidate' },
    Q08: { website: 'Website', facebook: 'Facebook', zalo: 'Zalo', friends: 'Friends / colleagues', seminar: 'Seminar / event', other: 'Other' },
  };
  const yes = v => v ? 'Yes' : 'No';
  const list = (o, v) => (v || []).map(x => o[x] || x).join(', ');
  const subs = s => s && (s.L || s.R) ? `L ${s.L} · R ${s.R} · W ${s.W} · S ${s.S}` : '';
  const T = { wmba: { exp: 5, mgmt: 2, ielts: 5.5 }, pso: { ielts: 5.5, band: 5 }, talent: { exp: 5, mgmt: 5, ielts: 6, band: 5.5 } };
  const MGMT = ['leader', 'manager', 'department_head', 'director'];

  // ---------------------------------------------------------------- tính lại như form
  const NOW = new Date(2026, 10, 17), NOW_IDX = NOW.getFullYear() * 12 + NOW.getMonth();
  const idx = p => p.y * 12 + p.m - 1;
  // Gộp giai đoạn chồng nhau, tính cả tháng đầu và cuối, làm tròn xuống 1 chữ số thập phân (giống yearsFrom của form)
  function years(rows) {
    const set = new Set();
    rows.forEach(r => { const b = r.to ? idx(r.to) : NOW_IDX; for (let i = idx(r.from); i <= b; i++) set.add(i); });
    return Math.floor(set.size * 10 / 12) / 10;
  }
  const mm = p => p ? `${String(p.m).padStart(2, '0')}/${p.y}` : 'Present';
  const period = r => `${mm(r.from)} – ${mm(r.to)}`;
  const parseD = s => { const [d, m, y] = s.split('/').map(Number); return new Date(y, m - 1, d); };
  // Bài thi tiếng Anh: Western và PSO dùng S03/S05/S06/S07, Talent dùng S21–S25
  function english(a) {
    const s = a.ans;
    if (a.brand === 'talent') return s.S21 === 'yes' ? { test: s.S22, score: s.S24, sub: s.S25, date: s.S23 } : { test: 'none' };
    return { test: s.S03, score: s.S05, sub: s.S06, date: s.S07, plan: s.S08 };
  }
  const SHORT = { ielts: 'IELTS', toefl: 'TOEFL iBT', toefl_2026: 'TOEFL iBT', pte: 'PTE', vstep: 'VSTEP', aptis: 'Aptis', peic: 'PEIC', eap: 'EAP', exempt: 'English exemption', none: 'No English certificate' };
  const englishText = a => { const e = english(a); return `${SHORT[e.test] || O.test[e.test]}${e.score ? ` ${e.score}` : ''}`; };

  // ---------------------------------------------------------------- giấy tờ
  const D = {
    photo: { code: 'U01', label: 'Passport-style photo', note: '3x4 or 4x6, plain background', kinds: ['image'], max: 1, req: true },
    id: { code: 'U02', label: s => s.P06 === 'passport' ? 'Passport' : 'Citizen ID card (CCCD)', note: s => s.P06 === 'passport' ? 'The photo page' : 'Front and back', kinds: ['pdf', 'image'], max: s => s.P06 === 'passport' ? 1 : 2, req: true },
    cv: { code: 'U09', label: 'CV / Resume', kinds: ['pdf'], max: 1, req: true },
    degree: { code: 'U03', label: 'Bachelor’s / Master’s degree certificate(s)', note: 'One shared slot for every declared degree', kinds: ['pdf', 'image'], max: 25, req: true },
    transcript: { code: 'U04', label: 'Academic transcript(s)', note: 'One shared slot for every declared degree', kinds: ['pdf', 'image'], max: 25, req: true },
    other: { code: 'U07', label: 'Other documents', kinds: ['pdf', 'image'], max: 3, req: false },
  };
  const awarded = s => s.S01.some(r => r.status !== 'awaiting');
  const DOCS = {
    wmba: [
      ['Personal', [D.photo, D.id, D.cv]],
      ['Education & English', [D.degree, D.transcript, { code: 'U05', label: 'English certificate', kinds: ['pdf', 'image'], max: 1, req: false }]],
      ['Scholarship', [
        { code: 'U06', label: 'Proof of position', note: 'HR letter, appointment letter or employment contract', kinds: ['pdf'], max: 3, req: true },
        { code: 'U08', label: 'Scholarship Application Letter', note: 'In English: motivation, reasons for choosing the programme, career goals', kinds: ['pdf'], max: 1, req: true },
      ]],
      ['Other', [D.other]],
    ],
    pso: [
      ['Personal', [D.photo, D.id, D.cv]],
      ['Degree', [
        Object.assign({}, D.degree, { req: awarded, note: s => awarded(s) ? D.degree.note : 'Not asked on the form while awaiting graduation. Request it once awarded.', cond: 'Not asked while every degree is awaiting graduation' }),
        Object.assign({}, D.transcript, { req: awarded, note: s => awarded(s) ? D.transcript.note : 'Interim transcript, if available' }),
      ]],
      ['English certificate', [{ code: 'U05', label: 'English certificate', note: s => s.S03 === 'none' ? 'Not asked on the form because no test has been taken. Request it once available.' : 'IELTS, TOEFL, PTE, VSTEP, PEIC, Aptis or EAP', kinds: ['pdf', 'image'], max: 1, req: false, cond: 'Optional; not asked when no test has been taken' }]],
      ['Subject exemption', [{ code: 'U06', label: 'Exemption evidence', note: 'CFA / ACCA / CPA Australia certificate, or Master’s degree and transcript', kinds: ['pdf'], max: 3, req: false, show: s => s.X01 === 'yes', cond: 'Optional; only with a subject exemption request' }]],
      ['Other', [D.other]],
    ],
    talent: [
      ['Signed forms', [
        { code: 'U11', label: 'Application Form', note: 'ISB Postgraduate Application Form, signed by hand', kinds: ['pdf'], max: 1, req: true },
        { code: 'U12', label: 'Endorsement Letter', note: 'Signed by HR or a manager, with company stamp', kinds: ['pdf'], max: 1, req: true, show: s => s.I02 === 'nominated', cond: 'Company-nominated only' },
        { code: 'U13', label: 'Recommendation Letter', note: 'Signed by the recommender', kinds: ['pdf'], max: 1, req: true, show: s => s.I02 === 'independent', cond: 'Independent only' },
      ]],
      ['Personal', [D.photo, D.id, D.cv]],
      ['Academic', [D.degree, D.transcript, { code: 'U05', label: 'English certificate', note: 'IELTS, TOEFL or PTE', kinds: ['pdf'], max: 1, req: false }]],
      ['Selection rounds', [{ code: 'CL', label: 'Commitment Letter', note: 'Submitted during Round 1', kinds: ['pdf'], max: 1, req: false, cond: 'Collected in Round 1' }]],
      ['Other', [D.other]],
    ],
  };
  const val = (x, s) => typeof x === 'function' ? x(s) : x;
  // Giấy tờ áp dụng cho đúng hồ sơ này, theo câu trả lời trên form
  const docGroups = a => DOCS[a.brand].map(([g, ds]) => [g, ds.filter(d => !d.show || d.show(a.ans)).map(d => ({
    code: d.code, label: val(d.label, a.ans), note: val(d.note, a.ans) || '', kinds: d.kinds, max: val(d.max, a.ans), required: !!val(d.req, a.ans),
  }))]).filter(([, ds]) => ds.length);
  const docsOf = a => docGroups(a).flatMap(([, ds]) => ds);
  const accept = d => d.kinds.map(k => k === 'pdf' ? '.pdf' : '.jpg,.jpeg,.png').join(',');
  const kindText = d => d.kinds.map(k => k === 'pdf' ? 'PDF' : 'image').join(' or ');

  // ---------------------------------------------------------------- các bước của form
  const F = (c, l, v, show) => ({ c, l, v, show });
  const H = (h, show) => ({ h, show });
  const phone = p => `${p.cc} ${p.num}`;
  const isVN = s => s.A04 === 'Vietnam';
  const personal = brand => [
    F('P02', 'Full name', s => s.P02), F('P01', 'Gender', s => O.P01[s.P01]), F('P04', 'Date of birth', s => s.P04),
    F('P07', 'Nationality', s => s.P07), F('P05', 'Place of birth', s => s.P05), F('P06', 'Document type', s => O.P06[s.P06]),
    { c: 'P08', l: 'Document number', secret: true },
    ...(brand === 'talent' ? [F('P11', 'Date of issue', s => s.P11), F('P12', 'Place of issue', s => s.P12)] : []),
    H('Contact details'), F('P03', 'Email', s => s.P03), F('A03', 'Mobile phone', s => phone(s.A03)),
    ...(brand === 'wmba' ? [] : [F('P10', 'This number is on Zalo', s => yes(s.P10))]),
    F('P09', 'LinkedIn profile', s => s.P09),
    H('Address'), F('A04', 'Country', s => s.A04), F('A02', 'Province / City', s => s.A02, isVN), F('A05', 'Ward / Commune', s => s.A05, isVN), F('A01', 'Street line', s => s.A01),
    ...(brand === 'talent' ? [H('Emergency contact'), F('K01', 'Full name', s => s.K01), F('K02', 'Relationship', s => s.K02), F('K03', 'Phone number', s => s.K03), F('K04', 'Email address', s => s.K04)] : []),
  ];
  const degrees = brand => ({ rep: 'S01', name: 'Degree', title: r => `${O.level[r.level]} · ${r.major || '—'}`, f: [
    F('S01_school', 'School / University', r => r.school),
    ...(brand === 'pso' ? [F('S01_status', 'Degree completion status', r => O.status[r.status])] : []),
    F('S01_year', 'Graduation year', r => r.year, r => r.status !== 'awaiting'),
    ...(brand === 'pso' ? [F('S01_award', 'Expected degree award date', r => r.award, r => r.status === 'awaiting')] : []),
    ...(brand === 'wmba' ? [] : [F('S01_mode', 'Study mode', r => O.mode[r.mode]), F('S01_gpa', 'Graduation GPA', r => r.gpa ? `${r.gpa} / ${r.scale}` : '')]),
  ] });
  const jobs = brand => ({ rep: 'W01', name: 'Position', title: r => `${r.title} · ${r.company}`, tag: r => r.nominee ? 'Company nomination' : '', f: [
    F('W01a', 'Period', period), F('W01c', 'Industry', r => O.industry[r.industry]), F('W01d', 'Company size', r => O.size[r.size]), F('W01f', 'Level', r => O.rank[r.level]),
    F('W01g', 'Number of direct reports', r => r.reports), F('W01h', 'Key responsibilities', r => r.desc),
    ...(brand === 'talent' ? [F('W01i', 'Company nomination', r => yes(r.nominee), (r, s) => s.I02 === 'nominated')] : []),
  ] });
  const calc = (s, k) => `${s} · ${k} years from employment history`;
  const tested = s => !['none', 'exempt'].includes(s.S03);
  const engFields = [
    F('S03', 'English certificate', s => O.test[s.S03]), F('S05', 'Overall score', s => s.S05, tested), F('S06', 'Sub-scores', s => subs(s.S06), tested), F('S07', 'Test date', s => s.S07, tested),
    F('S08', 'Planned test date', s => s.S08, s => s.S03 === 'none'),
  ];
  const referral = [F('Q08', 'How they heard about the programme', s => list(O.Q08, s.Q08)), F('Q09', 'Referred by', s => s.Q09)];
  const ESSAY_Q = [
    ['Q01', 'What motivated you to apply for this MBA programme?'], ['Q02', 'What are your short-term and long-term career goals?'],
    ['Q03', 'How do you believe this WMBA programme will support you in achieving your professional and personal goals?'],
    ['Q04', 'What unique experiences, skills, or perspectives would you bring to the WMBA cohort?'],
    ['Q05', 'How do you plan to balance your professional responsibilities, personal commitments, and academic workload throughout the programme?'],
    ['Q06', 'If your scholarship application is unsuccessful, what alternative plans would you consider for pursuing your career and educational goals?'],
    ['Q07', 'Beyond financial assistance, what would receiving this scholarship mean to you professionally and personally?'],
  ];
  const nominated = s => s.I02 === 'nominated', independent = s => s.I02 === 'independent';
  const CONSENT = {
    truth: 'The information provided is true and accurate.',
    privacy: 'Agrees to the Privacy Policy and Data Usage Terms.',
  };
  const STEPS = {
    wmba: [
      { t: 'Scholarship requirement', info: 'Information only: the form shows the scholarship conditions and collects no answers here. Every applicant is considered for the scholarship.' },
      { t: 'Personal information', f: personal('wmba') },
      { t: 'Education & English proficiency', f: [degrees('wmba'), { rep: 'S02', name: 'Certificate', head: 'Professional certificates', title: r => r.name, f: [F('S02_issuer', 'Issued by', r => r.issuer), F('S02_year', 'Issuance year', r => r.year)] }, H('English proficiency'), ...engFields] },
      { t: 'Work experience', f: [jobs('wmba'), F('W02', 'Total years of work experience', s => calc(O.W02[s.W02], years(s.W01))), F('W03', 'Total years in management roles', s => calc(`${s.W03} years`, years(s.W01.filter(r => MGMT.includes(r.level)))))] },
      { t: 'Languages & international exposure', f: [F('L01', 'Native language', s => s.L01), F('L02', 'Other languages', s => s.L02), F('L03', 'International experience', s => s.L03)] },
      { t: 'Additional questions', f: [{ essays: ESSAY_Q }, ...referral] },
      { t: 'Documents & declaration', docs: true, consents: [['C1', CONSENT.truth], ['C2', CONSENT.privacy]] },
    ],
    pso: [
      { t: 'Personal information', f: personal('pso') },
      { t: 'Education & English proficiency', f: [degrees('pso'), H('English proficiency'), ...engFields] },
      { t: 'Current work', f: [F('W01', 'Current status', s => O.W01[s.W01]), F('W02', 'Company / organisation', s => s.W02, s => s.W02), F('W03', 'Job title', s => s.W03, s => s.W02), F('W04', 'Industry', s => O.industry[s.W04], s => s.W02), F('W05', 'Level', s => O.rank[s.W05], s => s.W02), F('W06', 'Total years of work experience', s => O.W06[s.W06])] },
      { t: 'Additional information', f: [H('Subject exemption'), F('X01', 'Applies for a subject exemption', s => yes(s.X01 === 'yes')), F('X02', 'Basis for exemption', s => s.X02.join(', '), s => s.X01 === 'yes'), F('X03', 'Subjects requested (up to 2)', s => s.X03.join(', '), s => s.X01 === 'yes'), H('How they heard about the programme'), ...referral] },
      { t: 'Documents & declaration', docs: true, consents: [['C1', CONSENT.truth], ['C2', CONSENT.privacy]] },
    ],
    talent: [
      { t: 'Personal information', f: personal('talent') },
      { t: 'Your application', f: [F('I01', 'Study program', () => 'Master of Business Administration · MBA Talent'), F('I02', 'How they are applying', s => O.I02[s.I02])] },
      { t: 'Academic records & English', f: [degrees('talent'), H('English language proficiency'), F('S21', 'Has taken or intends to take an English test', s => yes(s.S21 === 'yes')), F('S22', 'Test', s => O.test[s.S22], s => s.S21 === 'yes'), F('S23', 'Test date (taken or planned)', s => s.S23, s => s.S21 === 'yes'), F('S24', 'Overall score', s => s.S24, s => s.S21 === 'yes'), F('S25', 'Sub-scores', s => subs(s.S25), s => s.S21 === 'yes')] },
      { t: 'Work & managerial experience', f: [
        jobs('talent'), F('W02', 'Total years of work experience', s => calc(`${s.W02} years`, years(s.W01))), F('W03', 'Total years in management roles', s => calc(`${s.W03} years`, years(s.W01.filter(r => MGMT.includes(r.level))))),
        H('Company nomination', nominated), F('N01', 'Company address', s => s.N01.address, nominated), F('N01', 'Company telephone', s => s.N01.phone, nominated), F('N01', 'Company website', s => s.N01.website, nominated),
        F('N02', 'Employer representative', s => `${s.N02.name}, ${s.N02.title}`, nominated), F('N02', 'Representative contact', s => `${s.N02.email} · ${s.N02.phone}`, nominated),
        H('Recommendation', independent), F('R01', 'Recommender', s => `${s.R01.name}, ${s.R01.title}, ${s.R01.company}`, independent), F('R01', 'Relationship to applicant', s => s.R01.relation, independent), F('R01', 'Recommender contact', s => [s.R01.email, s.R01.phone].filter(Boolean).join(' · '), independent)] },
      { t: 'Documents & declaration', docs: true, consents: [['C1', CONSENT.truth], ['C2', CONSENT.privacy]] },
    ],
  };

  // ---------------------------------------------------------------- điều kiện đọc từ form (chỉ tham khảo, không tự Pass/Fail)
  // Mỗi dòng: [tên, giá trị của ứng viên, yêu cầu trên form, ok | review | no | info (Academic tự quyết, không tính là mục cần kiểm tra), mã trường]
  const has = (a, c) => !!(a.docs[c] || []).length;
  function engCheck(a) {
    const e = english(a), t = T[a.brand], sub = e.sub ? Object.values(e.sub).map(Number).filter(Boolean) : [];
    const rule = `IELTS Academic ${t.ielts.toFixed(1)}${t.band ? `, no band below ${t.band.toFixed(1)}` : ''} or equivalent${a.brand === 'talent' ? ' (Year 1)' : ''}`;
    const src = a.brand === 'talent' ? 'S21–S25' : 'S03–S08';
    let st, v = englishText(a);
    if (e.test === 'none') { st = 'review'; if (e.plan) v += ` · test planned ${e.plan}`; if (a.brand === 'talent') v += ' · needed by 31/03/2027'; }
    else if (e.test === 'exempt') { st = 'review'; v += ' claimed · check degree country and graduation year'; }
    else {
      if (sub.length) v += ` · lowest band ${Math.min(...sub).toFixed(1)}`;
      if (e.test !== 'ielts') { st = 'review'; v += ' · check equivalence'; }
      else st = Number(e.score) >= t.ielts && (!t.band || !sub.length || Math.min(...sub) >= t.band) ? 'ok' : 'no';
      if (e.date && ['ielts', 'toefl', 'pte'].includes(e.test)) { const x = parseD(e.date); x.setFullYear(x.getFullYear() + 2); if (x < NOW) { v += ' · older than 2 years'; if (st === 'ok') st = 'review'; } }
      if (!has(a, 'U05')) { v += ' · certificate not uploaded'; if (st === 'ok') st = 'review'; }
    }
    return ['English', v, rule, st, `${src}, U05`];
  }
  function degreeCheck(a) {
    const s = a.ans, top = s.S01[0];
    if (a.brand === 'wmba') return ['Degree', `${O.level[top.level]}${top.major ? ` · ${top.major}` : ''}`, 'Bachelor’s degree or higher', s.S01.some(r => r.level !== 'high_school') ? 'ok' : 'no', 'S01'];
    // Form không hỏi khối ngành: CRM không tự kết luận Pre-MBA, Academic quyết từ chuyên ngành (S01_major)
    const wait = s.S01.every(r => r.status === 'awaiting');
    return ['Degree', `${O.level[top.level]} · ${top.major}${wait ? ` · awaiting graduation, expected ${top.award}` : ''}`,
      'Bachelor’s or higher in Business or Economics, university recognised by WSU Vietnam. Other fields need the Pre-MBA foundation', wait ? 'review' : 'info', 'S01'];
  }
  function checks(a) {
    const s = a.ans, t = T[a.brand], out = [];
    if (a.brand !== 'pso') {
      const total = years(s.W01), mg = years(s.W01.filter(r => MGMT.includes(r.level)));
      if (a.brand === 'wmba') {
        const big = years(s.W01.filter(r => ['200-999', '1000plus'].includes(r.size)));
        out.push(['Experience', `${O.W02[s.W02]} declared · ${big} years at companies with 200+ staff`, `At least ${t.exp} years at large enterprises`, s.W02 === 'under_5_years' ? 'no' : big >= t.exp ? 'ok' : 'review', 'W01, W02']);
      } else out.push(['Experience', `${s.W02} years declared · ${total} from employment history`, `More than ${t.exp} years`, Number(s.W02) <= t.exp ? 'no' : Math.abs(total - s.W02) > 1 ? 'review' : 'ok', 'W01, W02']);
      out.push(['Management', `${s.W03} years declared · ${mg} from employment history`, `At least ${t.mgmt} years, Leader level or above`, Number(s.W03) < t.mgmt ? 'no' : mg >= t.mgmt ? 'ok' : 'review', 'W01, W03']);
    }
    out.push(degreeCheck(a), engCheck(a));
    if (a.brand === 'wmba') out.push(['Proof of position', has(a, 'U06') ? 'Uploaded' : 'Missing', 'HR letter, appointment letter or employment contract', has(a, 'U06') ? 'ok' : 'no', 'U06']);
    if (a.brand === 'pso' && s.X01 === 'yes') out.push(['Subject exemption', `${s.X03.length} subject${s.X03.length === 1 ? '' : 's'} · ${s.X02.join(', ')}${has(a, 'U06') ? '' : ' · evidence not uploaded'}`, 'Up to 2 subjects, evidence before Orientation Day', 'review', 'X01–X03, U06']);
    if (a.brand === 'talent') {
      const c = nominated(s) ? 'U12' : 'U13';
      out.push([nominated(s) ? 'Endorsement' : 'Recommendation', has(a, c) ? `Letter uploaded · ${nominated(s) ? s.N02.name : s.R01.name}` : 'Letter missing', nominated(s) ? 'Endorsement Letter signed and stamped by the company' : 'Recommendation Letter signed by the recommender', has(a, c) ? 'ok' : 'no', `${c}, ${nominated(s) ? 'N02' : 'R01'}`]);
    }
    return out.map(([label, value, rule, st, src]) => ({ label, value, rule, st, src }));
  }
  // Lưu ý khi cấp offer, theo nội dung form đã nói với ứng viên
  function offerNotes(a) {
    const n = [];
    if (a.brand === 'pso' && a.ans.S03 === 'none') n.push('No English certificate yet. The form tells this applicant that the offer letter is issued only after a certificate is provided.');
    else if (english(a).test !== 'none' && english(a).test !== 'exempt' && !has(a, 'U05')) n.push('An English certificate is declared but the file has not been uploaded.');
    if (a.brand === 'pso' && !awarded(a.ans)) n.push(`Awaiting graduation (expected ${a.ans.S01[0].award}). Choose an intake after that date.`);
    if (a.brand === 'talent' && a.ans.S21 === 'no') n.push('No English test yet. The form asks for a certificate that meets Year 1 by 31/03/2027.');
    if (a.brand !== 'wmba') n.push(`Major: ${a.ans.S01.map(r => r.major).join(', ')}. Fields outside Business or Economics need the Pre-MBA foundation (4 subjects within 3 months).`);
    if (a.brand === 'pso' && a.ans.X01 === 'yes') n.push(`Subject exemption requested: ${a.ans.X03.join(', ')}.${has(a, 'U06') ? '' : ' Evidence not uploaded yet; the form asks for it before Orientation Day.'}`);
    return n;
  }
  const currentJob = a => a.brand === 'pso' ? (a.ans.W02 ? `${a.ans.W03} · ${a.ans.W02}` : O.W01[a.ans.W01]) : `${a.ans.W01[0].title} · ${a.ans.W01[0].company}`;
  // Dòng tóm tắt ở danh sách và nhãn cạnh tên
  const summary = a => a.brand === 'wmba' ? `${O.W02[a.ans.W02]} · ${a.ans.W03} in management` : a.brand === 'talent' ? `${nominated(a.ans) ? 'Company-nominated' : 'Independent'} · ${a.ans.W03} years in management` : `${O.W01[a.ans.W01].replace(' / business owner', '')} · ${O.W06[a.ans.W06]}`;
  const PROFILE = [
    ['check', 'Has items to check', a => checks(a).some(c => ['review', 'no'].includes(c.st))],
    ['docs', 'Missing required documents', a => docsOf(a).some(d => d.required && !has(a, d.code))],
    ['noeng', 'No English certificate', a => english(a).test === 'none'],
    ['exempt', 'Subject exemption request', a => a.brand === 'pso' && a.ans.X01 === 'yes', ['pso']],
    ['nom', 'Company-nominated', a => a.brand === 'talent' && nominated(a.ans), ['talent']],
    ['ind', 'Independent candidate', a => a.brand === 'talent' && independent(a.ans), ['talent']],
  ];

  // ---------------------------------------------------------------- các vòng xét theo brand (theo màn hình cảm ơn của từng form)
  // k: mã lưu trong hồ sơ · s: nhãn ngắn ở danh sách · kind: form (xét form) | session (phải xếp lịch) | docs (thẩm định giấy tờ)
  // docs: được yêu cầu bổ sung giấy tờ ở vòng này
  const ROUNDS = {
    wmba: [
      { k: 'R1', s: 'R1', t: 'Round 1', name: 'Application review', kind: 'form', docs: true },
      { k: 'R2', s: 'R2', t: 'Round 2', name: 'Interview', kind: 'session', noun: 'interview', mode: 'online', hint: 'One session with an Academic, an Industry expert or Alumnus, and the Scholarship Selection Board.' },
      { k: 'R3', s: 'R3', t: 'Round 3', name: 'Document validation', kind: 'docs', docs: true },
    ],
    pso: [
      { k: 'R1', s: 'AR', t: 'Application review', name: 'Form and documents', kind: 'form', docs: true, hint: 'The only review stage: check the answers and the documents together. Pass sends the application to offer approval. The form promises an answer within 7 working days.' },
    ],
    talent: [
      { k: 'R0', s: 'AR', t: 'Application review', name: 'Profile and documents', kind: 'form', docs: true, hint: 'The form promises an answer within 10–15 working days. Pass means shortlisted for the 3 selection rounds.' },
      { k: 'R1', s: 'R1', t: 'Round 1', name: 'Group Discussion & Individual Writing', kind: 'session', noun: 'group session', mode: 'online', docs: true, hint: 'Online. The applicant also submits the Commitment Letter in this round.' },
      { k: 'R2', s: 'R2', t: 'Round 2', name: 'Interview with HRD', kind: 'session', noun: 'interview', mode: 'online', hint: 'Announced to applicants as an online interview.' },
      { k: 'R3', s: 'R3', t: 'Round 3', name: 'Case Study & Presentation', kind: 'session', noun: 'presentation', mode: 'offline', hint: 'Announced to applicants as an on-campus session.' },
    ],
  };
  const PASSED = { wmba: 'All 3 rounds passed', pso: 'Application review passed', talent: 'Application review and all 3 rounds passed' };

  // So sánh 3 form cho trang Workflow & rules
  const COMPARE = [
    ['Form steps', a => STEPS[a].map(x => x.t)],
    ['Applicant types', { wmba: ['One type; everyone is considered for the scholarship'], pso: ['One type; optional subject exemption request'], talent: ['Nominated by a partner company', 'Independent candidate'] }],
    ['Experience', { wmba: ['At least 5 years at large enterprises', 'At least 2 years in management'], pso: ['No minimum; asked to plan study groups'], talent: ['More than 5 years', 'At least 5 years in management: the form blocks submission below this'] }],
    ['Degree', { wmba: ['Bachelor’s or higher'], pso: ['Bachelor’s or higher in Business or Economics', 'Other fields: Pre-MBA, decided by Academic from the major', 'Awaiting graduation is accepted'], talent: ['Bachelor’s or higher in Business or Economics', 'Other fields: Pre-MBA, decided by Academic from the major'] }],
    ['English', { wmba: ['IELTS 5.5 or equivalent'], pso: ['IELTS 5.5, no band below 5.0', 'No certificate: offer letter waits for it', 'Certificate file is optional'], talent: ['Year 1: IELTS 6.0, no band below 5.5', 'No certificate: needed by 31/03/2027'] }],
    ['Review stages in the portal', b => ROUNDS[b].map(x => `${x.t}: ${x.name}`)],
    ['Steps announced to applicants', { wmba: ['Application review', 'Interview', 'Scholarship interview', 'Result & offer'], pso: ['Application review', 'Offer letter', 'Enrolment fee and notarised copies', 'Orientation Day'], talent: ['Profile and document review', 'Group Discussion & Individual Writing', 'Interview with HRD', 'Case Study & Presentation', 'Scholarship result & offer'] }],
  ];
  const compareCell = (row, b) => typeof row[1] === 'function' ? row[1](b) : row[1][b];
  const allDocs = b => DOCS[b].flatMap(([, ds]) => ds).map(d => ({ code: d.code, label: d.code === 'U02' ? 'Citizen ID card or passport' : val(d.label, { S01: [] }), cond: d.cond || (d.req === false ? 'Optional' : '') }));

  // ---------------------------------------------------------------- câu trả lời mẫu, đúng cấu trúc từng form (dữ liệu giả)
  const ESSAYS = [
    'I now manage a function, not just a team, and I want a structured view of strategy, finance and people management. This programme lets me study without leaving my current role.',
    'In the short term I want to run a full regional P&L. In five years I aim to lead a business unit for a company expanding from Vietnam to Southeast Asia.',
    'The finance and strategy courses close the gaps I meet every week at work, and the cohort gives me peers from other industries to test decisions with.',
    'I can bring practical experience from manufacturing and distribution in Vietnam, and I enjoy organising study groups and sharing real cases from my work.',
    'My manager has agreed to flexible hours on class days. My family has agreed a weekly plan so I can protect two evenings and Saturday mornings for study.',
    'I would fund the programme from savings and a company training budget, and start one intake later if needed.',
    'It would confirm that the way I lead my team is worth investing in, and I would mentor younger applicants from my company in return.',
  ];
  const CO = [
    ['An Phat Consumer', 'retail_fmcg', '1000plus'], ['Sao Mai Bank', 'banking_finance', '1000plus'], ['Viet Delta Software', 'technology', '1000plus'],
    ['Hoa Sen Foods', 'retail_fmcg', '1000plus'], ['Cang Xanh Logistics', 'logistics', '200-999'], ['Binh Minh Land', 'real_estate', '1000plus'],
    ['Tam Duc Pharma', 'healthcare', '1000plus'], ['ABC Consulting', 'professional', '50-199'],
  ];
  const SCHOOLS = ['University of Economics Ho Chi Minh City', 'Foreign Trade University', 'Hanoi University of Science and Technology', 'RMIT Vietnam'];
  const WARDS = ['Phu Nhuan Ward', 'Tan Dinh Ward', 'Sai Gon Ward', 'Binh Thanh Ward'];
  const pick = (l, n) => l[n % l.length];
  const FEMALE = new Set(['Anh', 'Vân', 'Linh', 'Hân', 'Duyên', 'Ngọc', 'Thảo', 'Mai', 'Hà', 'Trang', 'Châu', 'Yến', 'Diệp', 'Lan']);
  function answers({ n, name, email, brand, v }) {
    const p2 = x => String(x).padStart(2, '0'), co = pick(CO, n), co2 = pick(CO, n + 3), passport = n % 6 === 5;
    const s = {
      P02: name, P01: FEMALE.has(name.split(' ').pop()) ? 'female' : 'male', P04: `${p2(3 + n % 25)}/${p2(1 + n % 9)}/${1985 + n % 8}`, P07: 'Vietnam', P05: pick(['Ho Chi Minh City', 'Hanoi', 'Da Nang City', 'Dong Nai'], n),
      P06: passport ? 'passport' : 'cccd', P08: passport ? `C${7000000 + n * 7919}` : `0${79 + n % 9}${String(100000000 + n * 7919137).slice(-9)}`, P03: email, P09: n % 3 ? '' : `linkedin.com/in/demo-${brand}-${n}`,
      A03: { cc: '+84', num: `9${String(10000000 + n * 371291).slice(-8)}`.replace(/(\d{3})(?=\d)/g, '$1 ') }, A04: 'Vietnam', A02: 'Ho Chi Minh City', A05: pick(WARDS, n), A01: `${12 + n} Nguyen Van Troi Street`,
      Q08: [pick(['website', 'facebook', 'friends', 'seminar'], n)], Q09: n % 3 === 0 ? 'Nguyễn Văn Khánh · K12 · 0903 123 456' : '',
    };
    const grad = 2008 + n % 6;
    if (brand === 'wmba') {
      // v: [kinh nghiệm, công ty lớn, quản lý, minh chứng, tiếng Anh], mỗi ký tự o | n | r
      const [ex, , mg, , en] = v.split('');
      s.S01 = [{ level: 'bachelor', year: grad, major: pick(['Business Administration', 'Finance', 'Marketing', 'Economics'], n), school: pick(SCHOOLS, n) }];
      if (n % 5 === 0) s.S01.unshift({ level: 'master', year: grad + 5, major: 'Master of Finance', school: pick(SCHOOLS, n + 1) });
      s.S02 = n % 4 === 0 ? [{ name: 'Project Management Professional (PMP)', issuer: 'PMI', year: 2021 }] : [];
      const none = en === 'x', toefl = en === 'r';
      Object.assign(s, { S03: none ? 'none' : toefl ? 'toefl' : 'ielts', S05: none ? '' : toefl ? '82' : en === 'n' ? '5.0' : (6 + n % 3 * 0.5).toFixed(1), S06: none ? null : toefl ? { L: '21', R: '22', W: '20', S: '19' } : en === 'n' ? { L: '5.0', R: '5.5', W: '4.5', S: '5.0' } : { L: '6.5', R: '6.5', W: '6.0', S: '6.0' }, S07: none ? '' : `${p2(10 + n % 9)}/${p2(1 + n % 8)}/2025`, S08: none ? '15/12/2026' : '' });
      const start = ex === 'n' ? 2022 : 2019, lead = mg === 'n' ? 'staff' : pick(['manager', 'department_head', 'leader', 'director'], n);
      s.W01 = [{ from: { m: 1 + n % 9, y: mg === 'r' ? 2025 : start }, to: null, company: co[0], industry: co[1], size: co[2], title: pick(['Sales Manager', 'Finance Manager', 'Head of Operations', 'Product Lead'], n), level: lead, reports: lead === 'staff' ? '' : String(4 + n % 12), desc: 'Plans the yearly targets, runs the team and reports to the business unit head.' }];
      if (ex !== 'n') s.W01.push({ from: { m: 1 + n % 7, y: 2015 }, to: { m: 12, y: mg === 'r' ? 2024 : 2018 }, company: co2[0], industry: co2[1], size: co2[2], title: pick(['Sales Executive', 'Senior Accountant', 'Supply Chain Analyst', 'Business Analyst'], n), level: 'staff', reports: '', desc: '' });
      Object.assign(s, { W02: ex === 'n' ? 'under_5_years' : ex === 'r' ? '5_to_10_years' : 'over_10_years', W03: mg === 'n' ? '1' : mg === 'r' ? '3' : '7', L01: 'Vietnamese', L02: 'English · speaking good, reading good, writing fair', L03: n % 2 ? 'Six-month assignment at the Singapore office.' : '' });
      ESSAY_Q.forEach(([c], i) => { s[c] = ESSAYS[i]; });
      return s;
    }
    s.P10 = n % 4 !== 3;
    const biz = !v.other;
    s.S01 = [{ level: 'bachelor', status: v.awaiting ? 'awaiting' : 'completed', year: v.awaiting ? '' : grad + 5, award: v.awaiting ? '30/06/2027' : '', major: biz ? pick(['Business Administration', 'Finance', 'Economics'], n) : pick(['Mechanical Engineering', 'English Linguistics', 'Computer Science'], n), school: pick(SCHOOLS, n), mode: pick(['fulltime_vn', 'joint_vn'], n), gpa: (7 + n % 3 * 0.4).toFixed(1), scale: '10' }];
    if (brand === 'pso') {
      const e = v.eng || 'ielts';
      Object.assign(s, { S03: e, S05: e === 'ielts' ? v.score || '6.0' : e === 'vstep' ? '6.5' : '', S06: e === 'ielts' ? (v.sub || { L: '6.0', R: '6.5', W: '5.5', S: '6.0' }) : null, S07: ['none', 'exempt'].includes(e) ? '' : `${p2(10 + n)}/05/2026`, S08: e === 'none' ? '03/2027' : '' });
      const st = v.work || 'employed', job = ['employed', 'self'].includes(st);
      Object.assign(s, { W01: st, W02: job ? co[0] : '', W03: job ? pick(['Operations Executive', 'Marketing Manager', 'Sales Team Leader'], n) : '', W04: job ? co[1] : '', W05: job ? pick(['staff', 'manager', 'team_leader'], n) : '', W06: v.awaiting ? '0' : job ? pick(['2_5', '5_10', 'lt2'], n) : 'lt2' });
      Object.assign(s, { X01: v.exempt ? 'yes' : 'no', X02: v.exempt ? ['ACCA'] : [], X03: v.exempt ? ['Information for Decision Making', 'Strategic Business Management'] : [] });
      return s;
    }
    Object.assign(s, { I02: v.type, P11: '10/06/2022', P12: 'Police Department of Administrative Management of Social Order', K01: 'Trần Văn Minh', K02: 'Parent', K03: '0903 123 456', K04: '' });
    Object.assign(s, v.eng === 'none' ? { S21: 'no' } : { S21: 'yes', S22: v.eng || 'ielts', S23: '20/05/2026', S24: v.score || '6.5', S25: v.sub || { L: '7.0', R: '6.5', W: '6.0', S: '6.5' } });
    s.W01 = [
      { from: { m: 6, y: 2022 }, to: null, nominee: v.type === 'nominated', company: co[0], industry: co[1], size: co[2], title: pick(['Head of Operations', 'Finance Director', 'Head of Sales'], n), level: pick(['department_head', 'director'], n), reports: String(12 + n), desc: 'Leads the department across the southern region.' },
      { from: { m: 3, y: 2018 }, to: { m: 5, y: 2022 }, company: co2[0], industry: co2[1], size: co2[2], title: 'Operations Manager', level: 'manager', reports: '6', desc: '' },
      { from: { m: 7, y: 2015 }, to: { m: 2, y: 2018 }, company: co2[0], industry: co2[1], size: co2[2], title: 'Operations Executive', level: 'staff', reports: '', desc: '' },
    ];
    Object.assign(s, { W02: '11', W03: '8' });
    if (v.type === 'nominated') Object.assign(s, { N01: { address: '25 Le Duan, Sai Gon Ward, Ho Chi Minh City', phone: '028 3822 1234', website: 'https://company.example' }, N02: { name: 'Lê Thị Hoa', title: 'HR Director', email: 'hr@company.example', phone: '0909 222 333' } });
    else s.R01 = { name: 'Phạm Văn Đức', title: 'Chief Operating Officer', company: co2[0], relation: 'Former line manager', email: 'duc.pham@company.example', phone: '' };
    return s;
  }

  window.CRM_FORMS = { O, STEPS, DOCS, docGroups, docsOf, allDocs, accept, kindText, checks, offerNotes, english, englishText, currentJob, summary, PROFILE, ROUNDS, PASSED, COMPARE, compareCell, answers, phone };
})();
