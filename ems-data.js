/* CRM Tuyển sinh MBA (PSO MBA, Western MBA) — cấu hình và dữ liệu gốc cho prototype.
 * Workflow và vai trò theo "MBA Admissions CMS": Sale · Academic · Operation · Admin.
 * Mọi tên người, email, số giấy tờ đều là dữ liệu giả. Tài khoản chỉ dùng cho demo. */
(function () {
  'use strict';

  const TODAY = new Date(2026, 10, 17); // 17/11/2026 – "hôm nay" của bản demo
  const at = (dayOffset, h = 9, m = 0) => { const d = new Date(TODAY); d.setDate(d.getDate() + dayOffset); d.setHours(h, m, 0, 0); return d.toISOString(); };

  // Brand dùng chung 1 cổng CRM. Phần ứng viên thấy (email, link bổ sung, thư offer) mang nhận diện riêng của từng brand.
  const BRANDS = {
    wmba: { name: 'Western MBA', full: 'Western MBA – PSO', prefix: 'WMBA', logo: 'assets/western-mba-logo.png', tone: 'b-wmba' },
    pso: { name: 'PSO MBA', full: 'PSO MBA', prefix: 'PMBA', logo: 'assets/PSO.svg', tone: 'b-pso' },
    // MBA Talent: mã theo form đang chạy (MBAT-0001, không có năm)
    talent: { name: 'MBA Talent', full: 'MBA Talent – Western Sydney University, hosted by PSO', prefix: 'MBAT', noYear: true, logo: 'assets/mba-talent-white.svg', tone: 'b-talent' },
  };

  // Tài khoản demo (mật khẩu chung demo123). brands = brand được phép xem và thao tác; Admin thấy mọi brand.
  const DEMO_PW = 'demo123';
  const USERS = {
    linh: { name: 'Linh Tran', role: 'sale', email: 'linh.tran@company.com', brands: ['wmba', 'pso'] },
    huy: { name: 'Huy Nguyen', role: 'sale', email: 'huy.nguyen@company.com', brands: ['wmba', 'talent'] },
    mai: { name: 'Mai Ho', role: 'sale', email: 'mai.ho@company.com', brands: ['pso'] },
    minh: { name: 'Dr. Minh Le', role: 'academic', email: 'minh.le@company.com', brands: ['wmba', 'pso', 'talent'] },
    thao: { name: 'Thao Pham', role: 'operation', email: 'thao.pham@company.com', brands: ['wmba', 'pso', 'talent'] },
    khoa: { name: 'Khoa Vu', role: 'admin', email: 'admin@company.com', brands: ['wmba', 'pso', 'talent'] },
  };
  const ROLE = { sale: 'Sale', academic: 'Academic', operation: 'Operation', admin: 'Admin' };
  const ROLE_DESC = {
    sale: 'Sees every application but acts only on assigned leads: emails the offer, records the applicant’s answer, requests offer revisions.',
    academic: 'Starts the review and records Pass / Fail for the 3 rounds. Notified of offer revision requests and the applicant’s answer.',
    operation: 'Receives applications that passed 3 rounds, grants or rejects the offer (uploads the offer letter), decides offer revision requests.',
    admin: 'Full access: can change any status and the assigned Sale.',
  };

  const CONFIG = {
    intakes: { '2027-01': 'Intake 01/2027', '2027-04': 'Intake 04/2027', '2027-07': 'Intake 07/2027', '2027-10': 'Intake 10/2027', other: 'Other' },
    // SLA (ngày làm việc) theo trạng thái
    sla: { NEW: 2, R1: 5, R2: 3, R3: 5, APPROVAL: 3, OFFER_GRANTED: 2, REVISE_OFFER: 3, RESUB: 2 },
    linkDays: 7, remindBeforeDays: 2, maxDocRevisions: 3, maxOfferRevisions: 1,
    thresholds: { expYears: 5, mgmtYears: 2, ielts: 5.5, mismatchYears: 1, largeSizeMin: '200–999' },
  };

  const DOCS = [
    { code: 'U01', label: 'ID photo', required: true },
    { code: 'U02', label: 'CV / Resume', required: true },
    { code: 'U03', label: 'Degree certificate', required: true, original: true },
    { code: 'U04', label: 'Transcript', required: true, original: true },
    { code: 'U05', label: 'English certificate', required: true },
    { code: 'U06', label: 'Proof of employment', required: true },
    { code: 'U07', label: 'Other documents', required: false },
    { code: 'U08', label: 'Scholarship letter', required: true },
  ];

  const FLAGS = [
    { code: 'F1', label: 'Experience ≥ 5 years' },
    { code: 'F2', label: 'Large company ≥ 5 years' },
    { code: 'F3', label: 'Management (Leader+) ≥ 2 years' },
    { code: 'F4', label: 'Proof of position' },
    { code: 'F5', label: 'English (IELTS ≥ 5.5)' },
  ];

  const R1_CHECKLIST = [
    { code: 'deg', label: 'Bachelor’s degree or higher' },
    { code: 'exp', label: 'Work experience' },
    { code: 'eng', label: 'English' },
  ];

  // 9 lý do chuẩn khi ứng viên từ chối offer (dùng cho báo cáo)
  const OFFER_REASONS = {
    FIN: 'Finance / tuition', LOC: 'Location does not suit', ABROAD: 'Prefers studying abroad', QUALITY: 'Programme below expectations',
    COMPETITOR: 'Chose another school', INTERNAL: 'Switched to another ISB programme', MAJOR: 'Major does not fit', BRAND: 'School brand / reputation', FAMILY: 'Needs to discuss with family',
  };

  // Trạng thái (Task › Subtask). FINAL = đã đóng và bị khoá, chỉ Admin đổi được.
  const TASKS = {
    NEW: { label: 'New', tone: 'c-new' },
    REVIEW: { label: 'Under Review', tone: 'c-review', subs: { R1: 'Round 1 – Application form review', R2: 'Round 2 – Interview', R3: 'Round 3 – Document validation' } },
    REVISE: { label: 'Waiting for Revise', tone: 'c-applicant', subs: { DOCS: 'Revise – Documents', OFFER: 'Revise – Offer' } },
    RESUB: { label: 'Application Resubmitted', tone: 'c-resub' },
    APPROVAL: { label: 'Waiting for Approval', tone: 'c-approval' },
    OFFER_GRANTED: { label: 'Offer Granted', tone: 'c-offer' },
    OFFER_SENT: { label: 'Offer Sent', tone: 'c-offer' },
    REVISION_REJECTED: { label: 'Revision Rejected', tone: 'c-applicant' },
    OFFER_ACCEPTED: { label: 'Offer Accepted', tone: 'c-offer' },
    OFFER_REJECTED: { label: 'Offer Rejected', tone: 'c-final', subs: OFFER_REASONS },
    REJECTED: { label: 'Application Rejected', tone: 'c-rejected', subs: { R1: 'Rejected – Round 1', R2: 'Rejected – Round 2', R3: 'Rejected – Round 3', FINAL: 'Rejected – Final approval', ADMIN: 'Rejected – Set by Admin' } },
  };
  const FINAL = ['OFFER_ACCEPTED', 'OFFER_REJECTED'];
  const CLOSED = ['OFFER_ACCEPTED', 'OFFER_REJECTED', 'REJECTED'];

  const ESSAYS = [
    'In 2022 my regional sales team missed target for two quarters after a key distributor exited the market. I rebuilt the channel plan with the team, moved two senior reps into key-account roles and set weekly pipeline reviews. Within three quarters we were 14% above target and kept all eight team members.',
    'I led the roll-out of a new order-to-cash process across four plants. Average collection time fell from 62 to 41 days, freeing roughly 35 billion VND in working capital in the first year.',
    'I now manage a function, not just a team, and I want a structured view of strategy, finance and people management. In three to five years I aim to lead a business unit for a regional company in Vietnam.',
    'I can bring practical experience from manufacturing and distribution in Vietnam, and I enjoy organising study groups and sharing real cases from my work.',
    'My company supports the programme and my manager has agreed to flexible hours on class days. My family has agreed a weekly plan so I can protect two evenings and Saturday mornings for study.',
  ];
  const COMPANIES = [
    ['Vinamilk', 'Retail & FMCG', '1,000+'], ['Techcombank', 'Banking, finance & insurance', '1,000+'], ['FPT Software', 'Technology & telecoms', '1,000+'],
    ['Masan Consumer', 'Retail & FMCG', '1,000+'], ['Gemadept', 'Logistics & supply chain', '200–999'], ['Novaland', 'Real estate & construction', '1,000+'],
    ['Pharmacity', 'Healthcare & pharmaceuticals', '1,000+'], ['ABC Consulting', 'Consulting & professional services', '50–199'],
  ];
  const FLAG_V = { o: 'ok', n: 'no', r: 'review' };
  const uid = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);

  // Hồ sơ vừa nhận từ form (trạng thái New). Lịch sử được dựng trong ems.js bằng chính các hàm workflow.
  function makeApp({ n, name, email, intake, sale, flags, noEnglish, brand = 'wmba' }) {
    const code = `${BRANDS[brand].prefix}${BRANDS[brand].noYear ? '' : '26'}-${String(n).padStart(4, '0')}`;
    const co = COMPANIES[n % COMPANIES.length], co2 = COMPANIES[(n + 3) % COMPANIES.length];
    const exp = flags[0] === 'o' ? 7 + (n % 5) : flags[0] === 'n' ? 3 + (n % 2) : 6;
    const mgmt = flags[2] === 'o' ? 3 + (n % 3) : flags[2] === 'n' ? 1 : 2.5;
    const a = {
      code, n, brand, name, email, intake, submittedAt: null, task: 'NEW', sub: null, since: null, sale: sale || null, academic: null, reviewStarted: false,
      ans: {
        P01: n % 2 ? 'Male' : 'Female', P04: `${String(3 + (n % 25)).padStart(2, '0')}/0${1 + (n % 9)}/19${85 + (n % 9)}`, P07: 'Vietnam',
        P08: `0${79 + (n % 9)}${String(19880000 + n * 7919).slice(-9)}`, A01: `${12 + n} Nguyễn Văn Trỗi, Phường Phú Nhuận`, A02: 'Ho Chi Minh City', A03: `+84 9${String(10000000 + n * 371291).slice(-8)}`,
        I03: intake === 'other' ? '2028' : '',
        S01: [{ year: 2008 + (n % 6), level: 'Bachelor', major: ['Business Administration', 'Finance', 'Marketing', 'Economics'][n % 4], school: ['ĐH Kinh tế TP.HCM', 'ĐH Ngoại thương', 'ĐH Bách khoa Hà Nội', 'RMIT Vietnam'][n % 4] }],
        S03: noEnglish ? 'None yet' : flags[4] === 'r' ? 'TOEFL iBT (0–120)' : 'IELTS Academic',
        S05: noEnglish ? '' : flags[4] === 'r' ? '82' : flags[4] === 'n' ? '5.0' : (6 + (n % 3) * 0.5).toFixed(1),
        S07: noEnglish ? '' : `1${n % 9}/0${1 + (n % 8)}/2025`, S08: noEnglish ? '15/12/2026' : '',
        W01: [
          { from: `0${1 + (n % 9)}/20${18 + (n % 4)}`, to: 'Present', company: co[0], industry: co[1], size: co[2], title: ['Sales Manager', 'Finance Manager', 'Head of Operations', 'Product Lead'][n % 4], level: flags[2] === 'n' ? 'Staff' : ['Manager', 'Department Head', 'Leader', 'Director'][n % 4] },
          { from: `0${1 + (n % 7)}/20${12 + (n % 4)}`, to: `12/20${17 + (n % 4)}`, company: co2[0], industry: co2[1], size: co2[2], title: ['Sales Executive', 'Senior Accountant', 'Supply Chain Analyst', 'Business Analyst'][n % 4], level: 'Staff' },
        ],
        W02: String(Math.round(exp)), W03: String(Math.round(mgmt)), expCalc: exp - 0.3, mgmtCalc: mgmt - 0.2,
        L01: 'Vietnamese', Q: ESSAYS, Q08: ['Website', 'Facebook', 'Friends – colleagues', 'Seminar'][n % 4], Q09: n % 3 === 0 ? 'Nguyễn Văn Khánh – K12 – 0903 123 456' : '',
        Q10: [['evening', 'weekday'], ['morning', 'weekend'], n % 2 ? ['afternoon', 'weekend'] : ['evening', 'weekend']],
      },
      flags: Object.fromEntries(FLAGS.map((f, i) => [f.code, { auto: FLAG_V[flags[i]], over: null }])),
      docs: {}, checks: {}, checkNotes: {}, originals: {}, rounds: [], interview: null, revisions: [], newDocs: [],
      offers: [], offerRevise: null, rejection: null, outcome: null, history: [], emails: [], audit: [],
    };
    const fb = { F1: `W01 = ${a.ans.expCalc.toFixed(1)} yrs, W02 = ${a.ans.W02}`, F2: `${co[2] === '50–199' ? 2.1 : a.ans.expCalc.toFixed(1)} yrs at companies of 200–999`, F3: `W01 Leader+ = ${a.ans.mgmtCalc.toFixed(1)} yrs, W03 = ${a.ans.W03}`, F4: flags[3] === 'o' ? 'U06 uploaded' : 'No U06', F5: `S03 = ${a.ans.S03}${a.ans.S05 ? ', S05 = ' + a.ans.S05 : ''}` };
    Object.keys(fb).forEach(k => { a.flags[k].basis = fb[k]; });
    const slug = name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').replace(/\s+/g, '_');
    DOCS.forEach(d => {
      if (d.code === 'U07' && n % 3) return;
      if (d.code === 'U05' && noEnglish) return;
      if (d.code === 'U06' && flags[3] === 'n') return;
      const files = [{ name: `${code}_${d.code}_1.${d.code === 'U01' ? 'jpg' : 'pdf'}`, orig: `${slug}_${d.code.toLowerCase()}.${d.code === 'U01' ? 'jpg' : 'pdf'}`, size: 180000 + ((n * 7 + d.code.charCodeAt(2) * 13) % 40) * 52000, src: 'Initial submission' }];
      if (d.code === 'U03' && n % 2) files.push({ name: `${code}_U03_2.pdf`, orig: `${slug}_master_degree.pdf`, size: 1250000, src: 'Initial submission' });
      a.docs[d.code] = files;
    });
    return a;
  }

  window.CRM_DATA = { TODAY, at, BRANDS, DEMO_PW, USERS, ROLE, ROLE_DESC, CONFIG, DOCS, FLAGS, R1_CHECKLIST, OFFER_REASONS, TASKS, FINAL, CLOSED, uid, makeApp };
})();
