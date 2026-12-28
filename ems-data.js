/* CRM Tuyển sinh MBA (PSO MBA, Western MBA) — cấu hình và dữ liệu gốc cho prototype.
 * Workflow và vai trò theo "MBA Admissions CMS": Sale · Academic · Operation · Admin.
 * Mọi tên người, email, số giấy tờ đều là dữ liệu giả. Tài khoản chỉ dùng cho demo. */
(function () {
  'use strict';
  const { docsOf, answers } = window.CRM_FORMS;

  const TODAY = new Date(2026, 10, 17); // 17/11/2026 – "hôm nay" của bản demo
  const at = (dayOffset, h = 9, m = 0) => { const d = new Date(TODAY); d.setDate(d.getDate() + dayOffset); d.setHours(h, m, 0, 0); return d.toISOString(); };

  // Brand dùng chung 1 cổng CRM. Phần ứng viên thấy (email, link bổ sung, thư offer) mang nhận diện riêng của từng brand.
  const BRANDS = {
    wmba: { name: 'Western MBA', full: 'Western MBA – PSO', prefix: 'WMBA', logo: 'assets/western-mba-logo.png', tone: 'b-wmba' },
    pso: { name: 'PSO MBA', full: 'PSO MBA', prefix: 'PSOMBA', noYear: true, logo: 'assets/pso-logo-2027.svg', tone: 'b-pso' },
    // Mã hồ sơ theo form đang chạy: PSOMBA-0001 và MBAT-0001 không có năm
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
    academic: 'Starts the review and records Pass / Fail for each review stage of the brand. Notified of offer revision requests and the applicant’s answer.',
    operation: 'Receives applications that passed every review stage, grants or rejects the offer (uploads the offer letter), decides offer revision requests.',
    admin: 'Full access: can change any status and the assigned Sale.',
  };

  const CONFIG = {
    intakes: { '2027-01': 'Intake 01/2027', '2027-04': 'Intake 04/2027', '2027-07': 'Intake 07/2027', '2027-10': 'Intake 10/2027' },
    // SLA (ngày làm việc) theo trạng thái
    sla: { NEW: 2, R1: 5, R2: 3, R3: 5, APPROVAL: 3, OFFER_GRANTED: 2, REVISE_OFFER: 3, RESUB: 2 },
    linkDays: 7, remindBeforeDays: 2, maxDocRevisions: 3, maxOfferRevisions: 1,
  };

  // 9 lý do chuẩn khi ứng viên từ chối offer (dùng cho báo cáo)
  const OFFER_REASONS = {
    FIN: 'Finance / tuition', LOC: 'Location does not suit', ABROAD: 'Prefers studying abroad', QUALITY: 'Programme below expectations',
    COMPETITOR: 'Chose another school', INTERNAL: 'Switched to another ISB programme', MAJOR: 'Major does not fit', BRAND: 'School brand / reputation', FAMILY: 'Needs to discuss with family',
  };

  // Vòng xét (subtask của Under Review và Application Rejected) khác nhau theo brand: xem ROUNDS trong ems-forms.js.
  // Trạng thái (Task › Subtask). FINAL = đã đóng và bị khoá, chỉ Admin đổi được.
  const TASKS = {
    NEW: { label: 'New', tone: 'c-new' },
    REVIEW: { label: 'Under Review', tone: 'c-review' },
    REVISE: { label: 'Waiting for Revise', tone: 'c-applicant', subs: { DOCS: 'Revise – Documents', OFFER: 'Revise – Offer' } },
    RESUB: { label: 'Application Resubmitted', tone: 'c-resub' },
    APPROVAL: { label: 'Waiting for Approval', tone: 'c-approval' },
    OFFER_GRANTED: { label: 'Offer Granted', tone: 'c-offer' },
    OFFER_SENT: { label: 'Offer Sent', tone: 'c-offer' },
    REVISION_REJECTED: { label: 'Revision Rejected', tone: 'c-applicant' },
    OFFER_ACCEPTED: { label: 'Offer Accepted', tone: 'c-offer' },
    OFFER_REJECTED: { label: 'Offer Rejected', tone: 'c-final', subs: OFFER_REASONS },
    REJECTED: { label: 'Application Rejected', tone: 'c-rejected', subs: { FINAL: 'Rejected – Final approval', ADMIN: 'Rejected – Set by Admin' } },
  };
  const FINAL = ['OFFER_ACCEPTED', 'OFFER_REJECTED'];
  const CLOSED = ['OFFER_ACCEPTED', 'OFFER_REJECTED', 'REJECTED'];

  const uid = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);

  // Hồ sơ vừa nhận từ form (trạng thái New). Câu trả lời và giấy tờ theo đúng form của brand (ems-forms.js).
  // Form không hỏi kỳ nhập học: intake để trống đến khi Operation cấp offer.
  function makeApp({ n, name, email, sale, v, missing = [], brand = 'wmba' }) {
    const code = `${BRANDS[brand].prefix}${BRANDS[brand].noYear ? '' : '26'}-${String(n).padStart(4, '0')}`;
    const a = {
      code, n, brand, name, email, intake: null, submittedAt: null, task: 'NEW', sub: null, since: null, sale: sale || null, academic: null, reviewStarted: false,
      ans: answers({ n, name, email, brand, v }),
      docs: {}, checks: {}, checkNotes: {}, originals: {}, rounds: [], sessions: {}, revisions: [], newDocs: [],
      offers: [], offerRevise: null, rejection: null, outcome: null, history: [], emails: [], audit: [],
    };
    const slug = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').replace(/\s+/g, '_');
    const noEng = a.ans.S03 === 'none' || a.ans.S21 === 'no';
    docsOf(a).forEach(d => {
      if (missing.includes(d.code) || d.code === 'CL' || (d.code === 'U07' && n % 3) || (d.code === 'U05' && (noEng || a.ans.S03 === 'exempt')) || (!d.required && ['U03', 'U04'].includes(d.code))) return;
      const count = d.code === 'U02' ? d.max : d.code === 'U03' ? a.ans.S01.length : 1;
      const ext = d.kinds.includes('pdf') ? 'pdf' : 'jpg';
      a.docs[d.code] = Array.from({ length: count }, (_, i) => ({ name: `${code}_${d.code}_${i + 1}.${ext}`, orig: `${slug}_${d.code.toLowerCase()}_${i + 1}.${ext}`, size: 180000 + ((n * 7 + d.code.charCodeAt(2) * 13 + i * 5) % 40) * 52000, src: 'Initial submission' }));
    });
    return a;
  }

  window.CRM_DATA = { TODAY, at, BRANDS, DEMO_PW, USERS, ROLE, ROLE_DESC, CONFIG, OFFER_REASONS, TASKS, FINAL, CLOSED, uid, makeApp };
})();
