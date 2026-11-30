// Demo data. Run `npm run seed` to reset. Names follow the design (Sunrise Realty, Arjun Kapoor, …).
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { db, DB_FILE, SCHEMA, insert, run, get, all, setSetting } from './db.js';
import { DEFAULT_COMPANY_SETTINGS, DEFAULT_PLATFORM_SETTINGS } from './lib/defaults.js';

let s = 42;
const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
const pickOne = (a) => a[Math.floor(rnd() * a.length)];
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const weighted = (pairs) => { const t = pairs.reduce((x, [, w]) => x + w, 0); let r = rnd() * t; for (const [v, w] of pairs) { if ((r -= w) <= 0) return v; } return pairs[0][0]; };

const d0 = new Date(Date.now() + 330 * 60000); // IST calendar date
const iso = (d) => d.toISOString().slice(0, 10);
const day = (n) => { const d = new Date(d0); d.setDate(d.getDate() + n); return iso(d); };
const dt = (n, hh = 10, mm = 0) => `${day(n)} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00`;
const mob = (n) => `+91 ${String(n).slice(0, 5)} ${String(n).slice(5)}`;
const initialsMobile = () => mob(String(int(70000, 99999)) + String(int(10000, 99999)));

const FIRST = ['Ankit', 'Sunita', 'Mohammed', 'Kavita', 'Rajesh', 'Pallavi', 'Deepak', 'Farah', 'Ritu', 'Sameer', 'Nikhil', 'Swati', 'Harish', 'Meghna', 'Varun', 'Anjali', 'Suresh', 'Lata', 'Imran', 'Gaurav', 'Tanvi', 'Yash', 'Bhavna', 'Kunal', 'Ramesh', 'Shalini', 'Aditya', 'Nisha', 'Prakash', 'Zoya', 'Vivek', 'Arti', 'Manoj', 'Sapna', 'Rohit', 'Komal', 'Sachin', 'Divya', 'Ajay', 'Heena'];
const LAST = ['Jain', 'Rao', 'Rizwan', 'Deshmukh', 'Nair', 'Shah', 'Choudhary', 'Khan', 'Malhotra', 'Patil', 'Bansal', 'Kulkarni', 'Pillai', 'Joshi', 'Agarwal', 'Bhatt', 'Mehta', 'Sinha', 'Qureshi', 'Saxena', 'Gupta', 'Shetty', 'Iyer', 'Pandey', 'Mishra', 'Kapoor', 'Reddy', 'Fernandes', 'Sawant', 'Thakur'];

export function seed() {
  // fresh database
  db.exec('PRAGMA foreign_keys = OFF;');
  for (const t of all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")) db.exec(`DROP TABLE IF EXISTS "${t.name}"`);
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(SCHEMA);
  db.exec('BEGIN');

  for (const [k, v] of Object.entries(DEFAULT_PLATFORM_SETTINGS)) setSetting(k, v);

  // ---------------- Platform ----------------
  const ALLP = ['view', 'add', 'edit', 'delete', 'export'];
  const pRole = (name, perms, sys = 0) => insert('platform_roles', { name, permissions: perms, is_system: sys });
  const prSuper = pRole('Super Admin', { dashboard: ALLP, customers: ALLP, plans: ALLP, payments: ALLP, tickets: ALLP, users: ALLP, settings: ALLP }, 1);
  const prCeo = pRole('CEO', { dashboard: ['view'], customers: ['view', 'export'], plans: ['view'], payments: ['view', 'export'], tickets: ['view'], users: ['view'], settings: [] });
  const prCto = pRole('CTO', { dashboard: ['view'], customers: ['view'], plans: ['view'], payments: [], tickets: ALLP, users: ['view'], settings: ['view'] });
  const prSupport = pRole('Support', { dashboard: [], customers: ['view'], plans: [], payments: [], tickets: ['view', 'edit'], users: [], settings: [] });
  const prFinance = pRole('Finance', { dashboard: ['view'], customers: ['view'], plans: ['view'], payments: ALLP, tickets: [], users: [], settings: [] });
  const pu = (o) => insert('platform_users', o);
  const vivek = pu({ name: 'Vivek Malhotra', emp_code: 'EMP-001', email: 'vivek@realestateguru.in', mobile: mob('9811122334'), designation: 'Founder & CEO', role_id: prSuper, address: 'Koramangala, Bengaluru 560034' });
  const anjali = pu({ name: 'Anjali Rao', emp_code: 'EMP-002', email: 'anjali@realestateguru.in', mobile: mob('9811122335'), designation: 'Support lead', role_id: prSupport, address: 'HSR Layout, Bengaluru' });
  pu({ name: 'Rakesh Iyer', emp_code: 'EMP-003', email: 'rakesh@realestateguru.in', mobile: mob('9811122336'), designation: 'CTO', role_id: prCto });
  pu({ name: 'Neha Bhatia', emp_code: 'EMP-004', email: 'neha@realestateguru.in', mobile: mob('9811122337'), designation: 'Finance manager', role_id: prFinance });
  pu({ name: 'Siddharth Jain', emp_code: 'EMP-005', email: 'sid@realestateguru.in', mobile: mob('9811122338'), designation: 'Co-founder', role_id: prCeo, status: 'Inactive' });

  // ---------------- Plans (PRD §5.4 launch prices) ----------------
  const plan = (o) => insert('plans', o);
  const pFree = plan({ name: 'Free', type: 'Free', lead_limit: 100, employee_limit: 2, director_limit: 1, prices: { 12: 0 }, status: 'Live', is_default: 1, tagline: 'Try the CRM', features: { finance: false, whatsapp: false, exports: false, import: true } });
  const pBasic = plan({ name: 'Basic', type: 'Basic', lead_limit: 10000, employee_limit: 10, director_limit: 2, prices: { 3: 5000, 6: 8000, 12: 12000 }, status: 'Live', tagline: 'For brokers', features: { finance: true, whatsapp: false, exports: true, import: true } });
  const pGold = plan({ name: 'Gold', type: 'Gold', lead_limit: 100000, employee_limit: 50, director_limit: 5, prices: { 3: 25000, 6: 40000, 12: 60000 }, discount_pct: 30, discount_from: day(-20), discount_to: day(60), status: 'Live', tagline: 'Most popular', features: { finance: true, whatsapp: true, exports: true, import: true } });
  const pPrem = plan({ name: 'Premium', type: 'Premium', lead_limit: 2000000, employee_limit: 500, director_limit: 20, prices: { 3: 125000, 6: 200000, 12: 300000, 24: 500000 }, discount_pct: 30, discount_from: day(-20), discount_to: day(60), status: 'Live', tagline: 'For developers', features: { finance: true, whatsapp: true, exports: true, import: true, scheduledExports: true } });
  plan({ name: 'Channel Partner Pro', type: 'Custom', lead_limit: 25000, employee_limit: 20, director_limit: 3, prices: { 6: 18000, 12: 30000 }, status: 'Draft', tagline: 'Custom plan', features: { finance: true, exports: true } });
  const plans = { [pFree]: { prices: { 12: 0 } }, [pBasic]: { prices: { 3: 5000, 6: 8000, 12: 12000 } }, [pGold]: { prices: { 3: 25000, 6: 40000, 12: 60000 } }, [pPrem]: { prices: { 3: 125000, 6: 200000, 12: 300000, 24: 500000 } } };

  // ---------------- Companies ----------------
  const COMPANIES = [
    ['Sunrise Realty', 'Arjun Kapoor', 'Mumbai', pGold, 12, 42, 1],
    ['Prime Homes Brokers', 'Sachin Deshpande', 'Pune', pGold, 12, 1, 0],
    ['Shree Estates', 'Mahesh Agarwal', 'Jaipur', pBasic, 6, 3, 0],
    ['UrbanNest Properties', 'Lakshmi Narayan', 'Bengaluru', pPrem, 12, 5, 1],
    ['Keystone Realtors', 'Vikas Chauhan', 'Noida', pGold, 3, 6, 0],
    ['Vastu Homes', 'Hemant Joshi', 'Nashik', pBasic, 6, 120, 0],
    ['Metro Brokers', 'Farhan Sheikh', 'Hyderabad', pPrem, 24, 700, 1],
    ['Green Acres Developers', 'Ritika Bose', 'Kolkata', pBasic, 12, 210, 0],
    ['Lakeview Realty', 'Prakash Menon', 'Kochi', pBasic, 6, -3, 0], // in grace period
    ['Coastal Homes', 'Diana Dsouza', 'Goa', pGold, 3, -25, 0], // expired beyond grace
    ['Royal Plots & Land', 'Gurpreet Singh', 'Chandigarh', pFree, 12, 300, 0],
    ['Skyward Infra', 'Aman Verma', 'Lucknow', pFree, 12, 340, 0],
    ['Heritage Estates', 'Kiran Patel', 'Ahmedabad', pBasic, 12, 160, 0],
  ];
  const companyIds = [];
  COMPANIES.forEach(([name, owner, city, planId, months, expiresIn, autopay], i) => {
    const start = (() => { const d = new Date(day(expiresIn)); d.setMonth(d.getMonth() - months); return iso(d); })();
    const slug = name.toLowerCase().replace(/[^a-z]+/g, '');
    const id = insert('companies', {
      name, owner_name: owner, email: `${owner.split(' ')[0].toLowerCase()}@${slug}.in`, mobile: i === 0 ? mob('9820011223') : mob(`98${int(10000000, 99999999)}`),
      website: `https://${slug}.in`, address: `${int(10, 400)}, ${pickOne(['MG Road', 'Link Road', 'Station Road', 'Ring Road'])}, ${city}`, city,
      gstin: i % 3 === 0 ? `27AAB${String(int(1000, 9999))}C1Z${i}` : null, pan: `AAB${String(int(10000, 99999))}C`, rera: i % 2 === 0 ? `A5${int(10000000, 99999999)}` : null,
      poc_name: owner, poc_mobile: mob(`97${int(10000000, 99999999)}`), poc_email: `poc@${slug}.in`,
      status: i === 11 ? 'Suspended' : 'Active', theme: ['indigo', 'ocean', 'emerald', 'sunset', 'maroon', 'graphite'][i % 6] === 'indigo' || i === 0 ? 'indigo' : ['indigo', 'ocean', 'emerald', 'sunset', 'maroon', 'graphite'][i % 6],
      plan_id: planId, plan_months: months, plan_start: start, plan_expiry: day(expiresIn), autopay,
      settings: i === 0 ? { security: { ...DEFAULT_COMPANY_SETTINGS.security, directorImpersonation: true } } : {},
      created_at: `${start} 10:00:00`,
    });
    companyIds.push(id);
  });
  const sunrise = companyIds[0];

  // ---------------- Roles per company ----------------
  const roleIds = {};
  for (const cid of companyIds) {
    roleIds[cid] = {};
    for (const [base, name] of [['admin', 'Admin'], ['director', 'Director'], ['manager', 'Manager'], ['tl', 'Team Leader'], ['executive', 'Sales Executive'], ['hr', 'Reception / HR']]) {
      roleIds[cid][base] = insert('roles', { company_id: cid, name, base, permissions: {}, is_default: 1 });
    }
  }
  insert('roles', { company_id: sunrise, name: 'Channel Partner', base: 'executive', permissions: { leads: ['view', 'add', 'edit'], projects: ['view', 'share'], clients: ['view'], attendance: [], leave: [], expenses: ['view', 'add'], dashboard: ['view'] } });

  // ---------------- Employees (Sunrise) ----------------
  const R = roleIds[sunrise];
  const emp = (code, name, mobile, base, managerId, extra = {}) => insert('users', {
    company_id: sunrise, emp_code: code, name, mobile: mob(mobile), whatsapp: mob(mobile), email: `${name.split(' ')[0].toLowerCase()}@sunriserealty.in`,
    role_id: R[base], manager_id: managerId, joining_date: day(-int(120, 900)), dob: `19${int(80, 99)}-0${int(1, 9)}-1${int(0, 9)}`,
    address: `${pickOne(['Andheri West', 'Powai', 'Bandra East', 'Goregaon', 'Thane West', 'Malad'])}, Mumbai`,
    emergency_name: `${pickOne(FIRST)} ${name.split(' ')[1]}`, emergency_relation: pickOne(['Spouse', 'Father', 'Mother', 'Brother']), emergency_mobile: initialsMobile(),
    id_proof_type: 'Aadhaar', id_proof_no: `XXXX XXXX ${int(1000, 9999)}`, monthly_target: base === 'executive' ? 4 : base === 'tl' ? 10 : 0, ...extra,
  });
  const arjun = emp('SR-001', 'Arjun Kapoor', '9820011223', 'admin', null);
  const meera = emp('SR-002', 'Meera Kapoor', '9820011224', 'director', null);
  const rahul = emp('SR-003', 'Rahul Mehta', '9820011225', 'manager', meera);
  const deepa = emp('SR-004', 'Deepa Menon', '9820011229', 'manager', meera);
  const priya = emp('SR-005', 'Priya Sharma', '9820011226', 'tl', rahul);
  const sanjay = emp('SR-006', 'Sanjay Kulkarni', '9820011230', 'tl', rahul);
  const arvind = emp('SR-007', 'Arvind Joshi', '9820011231', 'tl', deepa);
  const amit = emp('SR-008', 'Amit Verma', '9820011227', 'executive', priya);
  const sneha = emp('SR-009', 'Sneha Iyer', '9820011232', 'executive', priya);
  const karan = emp('SR-010', 'Karan Singh', '9820011233', 'executive', priya);
  const vikram = emp('SR-011', 'Vikram Rao', '9820011234', 'executive', sanjay);
  const nehaG = emp('SR-012', 'Neha Gupta', '9820011235', 'executive', sanjay);
  const rohan = emp('SR-013', 'Rohan Das', '9820011236', 'executive', sanjay);
  const kavya = emp('SR-014', 'Kavya Reddy', '9820011237', 'executive', arvind);
  const manish = emp('SR-015', 'Manish Tiwari', '9820011238', 'executive', arvind);
  const pooja = emp('SR-016', 'Pooja Nair', '9820011228', 'hr', arjun);
  emp('SR-017', 'Suresh Pawar', '9820011239', 'executive', arvind, { status: 'Inactive' });
  const execs = [amit, sneha, karan, vikram, nehaG, rohan, kavya, manish];
  const tls = [priya, sanjay, arvind];
  const allEmp = [arjun, meera, rahul, deepa, priya, sanjay, arvind, ...execs, pooja];
  const names = Object.fromEntries(all('SELECT id, name FROM users').map((u) => [u.id, u.name]));

  // Other companies: Admin + a few staff so their portals work
  companyIds.slice(1).forEach((cid, i) => {
    const c = get('SELECT * FROM companies WHERE id = ?', cid);
    const a = insert('users', { company_id: cid, emp_code: 'E-001', name: c.owner_name, mobile: c.mobile, email: c.email, role_id: roleIds[cid].admin, joining_date: c.plan_start });
    const m = insert('users', { company_id: cid, emp_code: 'E-002', name: `${pickOne(FIRST)} ${pickOne(LAST)}`, mobile: mob(`96${int(10000000, 99999999)}`), role_id: roleIds[cid].manager, manager_id: a, joining_date: c.plan_start });
    for (let k = 0; k < (i % 3) + 1; k++) insert('users', { company_id: cid, emp_code: `E-00${k + 3}`, name: `${pickOne(FIRST)} ${pickOne(LAST)}`, mobile: mob(`95${int(10000000, 99999999)}`), role_id: roleIds[cid].executive, manager_id: m, joining_date: c.plan_start });
  });

  // ---------------- Projects & units (Sunrise) ----------------
  const proj = (o) => insert('projects', { company_id: sunrise, ...o });
  const P = {
    skyline: proj({ name: 'Skyline Residency', developer: 'Sunrise Developers', property_types: ['Flat / Apartment'], rera: 'P51800045678', possession_date: '2028-06-30', address: 'Link Road, Andheri West, Mumbai 400053', city: 'Mumbai', location: 'Andheri West', map_url: 'https://maps.google.com/?q=Andheri+West', land_area: '3.2 acres', towers: 3, floors: 24, total_units: 432, unit_types: [{ type: '1 BHK', carpet: '480', builtup: '640', price: '₹ 55 – 65 L' }, { type: '2 BHK', carpet: '750', builtup: '980', price: '₹ 85 L – 1 Cr' }, { type: '3 BHK', carpet: '1,080', builtup: '1,400', price: '₹ 1.2 – 1.5 Cr' }], amenities: ['Swimming pool', 'Clubhouse', 'Gym', 'Kids play area', '24×7 security', 'Power backup'], links: [{ label: 'Website', url: 'https://sunriserealty.in/skyline' }, { label: 'YouTube walkthrough', url: 'https://youtube.com/' }], media: [{ kind: 'Brochure', name: 'Skyline-brochure.pdf', url: '#', shareable: true }, { kind: 'Price list', name: 'Skyline-price-list.pdf', url: '#', shareable: true }, { kind: 'Floor plans', name: 'Skyline-floor-plans.pdf', url: '#', shareable: false }], shareable: { rera: true, address: true, amenities: true, price: true }, price_from: 5500000, price_to: 15000000, status: 'Open for sale', description: '3 towers of premium 1, 2 and 3 BHK homes on Link Road, 5 minutes from Andheri metro.' }),
    green: proj({ name: 'Green Valley Plots', developer: 'Sunrise Developers', property_types: ['Plot'], rera: 'P52100023456', possession_date: '2027-03-31', address: 'Old Mumbai–Pune Highway, Lonavala 410401', city: 'Lonavala', location: 'Lonavala', land_area: '18 acres', total_units: 160, plot_sizes: '1,200 – 3,000 sq ft', unit_types: [{ type: 'Plot', carpet: '1,800', builtup: '', price: '₹ 40 – 60 L' }], amenities: ['Garden', 'Jogging track', '24×7 security', 'Clubhouse'], links: [{ label: 'Website', url: 'https://sunriserealty.in/green-valley' }], media: [{ kind: 'Brochure', name: 'GreenValley-brochure.pdf', url: '#', shareable: true }, { kind: 'Site map', name: 'GreenValley-layout.pdf', url: '#', shareable: true }], shareable: { rera: true, address: true, amenities: true, price: true }, price_from: 3600000, price_to: 7200000, status: 'Open for sale', description: 'Gated NA plots with clear title, 10 minutes from Lonavala station.' }),
    palm: proj({ name: 'Palm Grove Villas', developer: 'Sunrise Developers', property_types: ['Villa'], rera: 'P52000034567', possession_date: '2027-12-31', address: 'Nagaon Beach Road, Alibaug 402201', city: 'Alibaug', location: 'Alibaug', land_area: '6 acres', total_units: 48, unit_types: [{ type: '3 BHK', carpet: '1,900', builtup: '2,400', price: '₹ 1.4 – 1.8 Cr' }, { type: '4 BHK villa', carpet: '2,800', builtup: '3,600', price: '₹ 2.6 – 3.2 Cr' }], amenities: ['Swimming pool', 'Clubhouse', 'Garden', 'Parking'], links: [{ label: 'Instagram', url: 'https://instagram.com/' }], media: [{ kind: 'Brochure', name: 'PalmGrove-brochure.pdf', url: '#', shareable: true }], shareable: { rera: true, address: true, amenities: true, price: false }, price_from: 14000000, price_to: 32000000, status: 'Open for sale', description: 'Private-pool villas 400 m from Nagaon beach.' }),
    orchid: proj({ name: 'Orchid Heights', developer: 'Orchid Builders (JV)', property_types: ['Flat / Apartment'], rera: 'P51700056789', possession_date: '2029-09-30', address: 'Ghodbunder Road, Thane West 400615', city: 'Thane', location: 'Thane West', land_area: '2.1 acres', towers: 2, floors: 30, total_units: 360, unit_types: [{ type: '2 BHK', carpet: '700', builtup: '920', price: '₹ 70 – 80 L' }, { type: '3 BHK', carpet: '980', builtup: '1,280', price: '₹ 1 – 1.15 Cr' }], amenities: ['Gym', 'Kids play area', 'Lift', 'Power backup'], links: [], media: [], shareable: { rera: true, address: true }, price_from: 7000000, price_to: 11500000, status: 'Pre-launch', description: 'Pre-launch twin towers with lake views.' }),
    harbour: proj({ name: 'Harbour Point Commercial', developer: 'Sunrise Developers', property_types: ['Commercial'], rera: 'P51800067890', possession_date: '2026-03-31', address: 'BKC, Mumbai', city: 'Mumbai', location: 'BKC', total_units: 60, unit_types: [{ type: 'Office', carpet: '600', builtup: '800', price: '₹ 2.2 Cr' }], status: 'Fully sold', description: 'Grade-A offices — fully sold.' }),
  };
  const projList = [P.skyline, P.green, P.palm, P.orchid];
  const unitPrice = { [P.skyline]: [['1 BHK', 5800000], ['2 BHK', 9200000], ['3 BHK', 13500000]], [P.green]: [['Plot', 4500000]], [P.palm]: [['3 BHK', 16000000], ['4 BHK villa', 29000000]], [P.orchid]: [['2 BHK', 7500000], ['3 BHK', 10800000]] };
  const unitsBy = {};
  for (const pid of projList) {
    unitsBy[pid] = [];
    const types = unitPrice[pid];
    const n = pid === P.green ? 40 : 36;
    for (let k = 1; k <= n; k++) {
      const [type, price] = types[k % types.length];
      const code = pid === P.green ? `Plot ${100 + k}` : pid === P.palm ? `Villa ${k}` : `${pickOne(['A', 'B', 'C'])}-${int(2, 22)}${String(int(1, 8)).padStart(2, '0')}`;
      unitsBy[pid].push(insert('units', { company_id: sunrise, project_id: pid, code, type, area: type === 'Plot' ? `${pickOne([1200, 1800, 2400, 3000])} sq ft` : null, price, status: weighted([['Available', 70], ['On hold', 8], ['Sold', 12]]) }));
    }
  }

  // ---------------- Leads (Sunrise) ----------------
  const statuses = [['New', 18], ['Contacted', 22], ['Interested', 16], ['Site visit scheduled', 8], ['Site visit done', 10], ['Negotiation', 6], ['Token received', 5], ['Lost', 15]];
  const sources = [['Website', 20], ['Facebook', 18], ['Walk-in', 9], ['Referral', 8], ['99acres', 14], ['Google ads', 12], ['MagicBricks', 8], ['Channel partner', 5], ['Cold call', 6]];
  const budgets = { [P.skyline]: [[5500000, 6500000], [8500000, 10000000], [12000000, 15000000]], [P.green]: [[4000000, 5000000], [6000000, 6000000]], [P.palm]: [[14000000, 18000000], [30000000, 30000000]], [P.orchid]: [[7000000, 8000000], [10000000, 11500000]] };
  const leadIds = []; const tokenLeads = [];
  const fixed = [
    ['Ankit Jain', '9876543210', P.skyline, '2 BHK', 'Website', 'Interested', 'Hot', amit, dt(0, 16, 30)],
    ['Sunita Rao', '9988776655', P.green, 'Plot', 'Facebook', 'Site visit scheduled', 'Warm', sneha, dt(1, 11, 0)],
    ['Mohammed Rizwan', '9769012345', P.skyline, '3 BHK', 'Walk-in', 'Negotiation', 'Hot', karan, dt(0, 18, 0)],
    ['Kavita Deshmukh', '9004055678', P.orchid, '2 BHK', '99acres', 'Contacted', 'Cold', vikram, dt(2, 10, 0)],
    ['Rajesh Nair', '9819033445', P.skyline, '3 BHK', 'Referral', 'Token received', 'Hot', amit, null],
    ['Pallavi Shah', '9930066778', P.green, 'Plot', 'Google ads', 'New', 'Warm', null, dt(0, 13, 0)],
    ['Deepak Choudhary', '9833099001', P.palm, '4 BHK villa', 'Website', 'Site visit done', 'Hot', sneha, dt(-2, 12, 0)],
    ['Farah Khan', '9702011122', P.skyline, '1 BHK', 'Facebook', 'Lost', 'Cold', karan, null],
    ['Ritu Malhotra', '9820122334', P.skyline, '2 BHK', 'Website', 'Site visit scheduled', 'Hot', amit, dt(0, 15, 0)],
    ['Sameer Patil', '9821455667', P.skyline, '3 BHK', 'MagicBricks', 'Site visit scheduled', 'Warm', vikram, dt(0, 17, 30)],
  ];
  const N = 640;
  for (let i = 0; i < N; i++) {
    let name, mobile, pid, unit, source, status, prio, assignee, follow;
    if (i < fixed.length) [name, mobile, pid, unit, source, status, prio, assignee, follow] = fixed[i];
    else {
      name = `${pickOne(FIRST)} ${pickOne(LAST)}`; mobile = `${pickOne(['98', '99', '97', '90', '88', '70'])}${int(10000000, 99999999)}`;
      pid = weighted([[P.skyline, 40], [P.green, 25], [P.palm, 15], [P.orchid, 20]]);
      unit = pickOne(unitPrice[pid])[0]; source = weighted(sources); status = weighted(statuses);
      prio = weighted([['Hot', 25], ['Warm', 45], ['Cold', 30]]);
      assignee = rnd() < 0.06 ? null : pickOne(execs);
      const closed = ['Token received', 'Lost'].includes(status);
      follow = closed ? null : (() => { const r = rnd(); const off = r < 0.18 ? 0 : r < 0.3 ? -int(1, 6) : int(1, 14); return dt(off, int(10, 18), pickOne([0, 30])); })();
    }
    const created = -int(0, 170);
    const [bmin, bmax] = pickOne(budgets[pid]);
    const visitDone = ['Site visit done', 'Negotiation', 'Token received'].includes(status) || (status === 'Lost' && rnd() < 0.2);
    const tl = assignee ? get('SELECT manager_id FROM users WHERE id = ?', assignee).manager_id : null;
    const id = insert('leads', {
      company_id: sunrise, name, mobile: mob(mobile), whatsapp: mob(mobile), email: rnd() < 0.5 ? `${name.split(' ')[0].toLowerCase()}${int(1, 99)}@gmail.com` : null,
      city: pickOne(['Mumbai', 'Thane', 'Navi Mumbai', 'Pune']), project_ids: rnd() < 0.15 ? [pid, pickOne(projList)].filter((v, k, a) => a.indexOf(v) === k) : [pid],
      unit_type: unit, budget_min: bmin, budget_max: bmax, purpose: pickOne(['Self-use', 'Investment']), timeline: pickOne(['Immediate', '1–3 months', '3–6 months', '6+ months']),
      source, campaign: source === 'Facebook' ? 'Diwali offer' : source === 'Google ads' ? 'Skyline search' : null,
      assignee_id: assignee, created_by: tl || pooja, status, priority: prio, next_followup: follow,
      site_visit_status: visitDone ? 'Done' : status === 'Site visit scheduled' ? 'Scheduled' : null,
      site_visit_at: visitDone ? dt(Math.min(created + int(3, 30), 0), int(10, 17)) : status === 'Site visit scheduled' ? (follow || dt(1, 11)) : null,
      token_status: status === 'Token received' ? 'Token received' : null,
      created_at: dt(created, int(9, 19), int(0, 59)), updated_at: dt(Math.min(created + int(0, 20), 0), int(9, 19)), last_activity: dt(Math.min(created + int(0, 25), 0), int(9, 19)),
    });
    leadIds.push(id);
    const by = assignee || pooja;
    insert('lead_activities', { company_id: sunrise, lead_id: id, type: 'create', text: `Lead created from ${source}`, by_user_id: tl || pooja, by_name: names[tl || pooja], created_at: dt(created, 9, 30) });
    if (assignee) insert('lead_activities', { company_id: sunrise, lead_id: id, type: 'assign', text: `Assigned to ${names[assignee]}`, by_user_id: tl, by_name: names[tl], created_at: dt(created, 9, 45) });
    // status history walk
    const path = ['New', 'Contacted', 'Interested', 'Site visit scheduled', 'Site visit done', 'Negotiation', 'Token received'];
    const target = status === 'Lost' ? path[int(1, 4)] : status;
    let prev = 'New'; let k = 1;
    for (const st of path.slice(1)) {
      if (path.indexOf(st) > path.indexOf(target)) break;
      insert('lead_status_history', { company_id: sunrise, lead_id: id, from_status: prev, to_status: st, reason: pickOne(['Spoke to client, keen on the project', 'Client asked for price list', 'Visited with family', 'Liked the sample flat', 'Discussed payment plan', 'Follow-up call done']), by_user_id: by, by_name: names[by], created_at: dt(Math.min(created + k * 2, 0), int(10, 18)) });
      prev = st; k++;
    }
    if (status === 'Lost') insert('lead_status_history', { company_id: sunrise, lead_id: id, from_status: prev, to_status: 'Lost', sub_status: 'Budget mismatch', reason: 'Budget mismatch — bought elsewhere', by_user_id: by, by_name: names[by], created_at: dt(Math.min(created + k * 2, 0), 12) });
    if (i < 200 && assignee) {
      for (let c = 0; c < int(1, 3); c++) insert('lead_activities', { company_id: sunrise, lead_id: id, type: pickOne(['call', 'call', 'note', 'whatsapp']), text: pickOne(['Called — discussed 2 BHK options', 'Shared brochure on WhatsApp', 'Client wants a weekend visit', 'Asked about home-loan tie-ups', 'Not reachable, will try again']), by_user_id: assignee, by_name: names[assignee], created_at: dt(Math.min(created + c + 1, 0), int(10, 18)) });
    }
    if (status === 'Token received') tokenLeads.push({ id, name, mobile: mob(mobile), pid, unit, assignee, bmax });
  }
  // calls logged today (for "fresh calls today")
  for (let i = 0; i < 120; i++) {
    const lid = pickOne(leadIds.slice(0, 300)); const l = get('SELECT assignee_id FROM leads WHERE id = ?', lid);
    if (l.assignee_id) insert('lead_activities', { company_id: sunrise, lead_id: lid, type: 'call', text: pickOne(['Fresh call — interested', 'Called, asked to call back', 'Discussed site visit']), by_user_id: l.assignee_id, by_name: names[l.assignee_id], created_at: dt(0, int(9, 18), int(0, 59)) });
  }

  // ---------------- Clients (from token-received leads) ----------------
  for (const [n, t] of tokenLeads.entries()) {
    const unitId = unitsBy[t.pid][n % unitsBy[t.pid].length];
    const u = get('SELECT * FROM units WHERE id = ?', unitId);
    run("UPDATE units SET status = 'Booked' WHERE id = ?", unitId);
    const deal = u.price; const token = Math.round(deal * 0.05 / 1000) * 1000; const tokenDay = n < 6 ? -int(0, 5) : -int(6, 150); // a few bookings this week
    const status = weighted([['Payment due', 55], ['Agreement signed', 20], ['Fully paid', 8], ['Registry done', 10], ['Cancelled', 7]]);
    const second = rnd() < 0.4 ? pickOne(execs) : null;
    const cid = insert('clients', {
      company_id: sunrise, lead_id: t.id, name: t.name, mobile: t.mobile, project_id: t.pid, unit_id: unitId, unit_label: `${u.code} · ${u.type}`,
      deal_value: deal, discount: rnd() < 0.3 ? 200000 : 0, other_charges: t.pid === P.skyline ? [{ label: 'Parking', amount: 300000 }, { label: 'Club membership', amount: 150000 }, { label: 'GST (5%)', amount: Math.round(deal * 0.05) }, { label: 'Stamp duty (6%)', amount: Math.round(deal * 0.06) }] : [{ label: 'Stamp duty (6%)', amount: Math.round(deal * 0.06) }],
      token_amount: token, token_date: day(tokenDay), agreement_status: ['Agreement signed', 'Registry done', 'Fully paid'].includes(status) ? 'Signed' : 'Pending',
      registry_date: status === 'Registry done' ? day(tokenDay + 60) : null, assignee_id: t.assignee, second_assignee_id: second, status,
      financier_name: rnd() < 0.6 ? pickOne(['HDFC Bank', 'SBI Home Loans', 'ICICI Bank', 'Bajaj Housing Finance']) : null,
      loan_sanctioned: Math.round(deal * 0.7), loan_disbursed: Math.round(deal * 0.7 * rnd() * 0.6), loan_officer: `${pickOne(FIRST)} ${pickOne(LAST)} · ${initialsMobile()}`,
      cancel_reason: status === 'Cancelled' ? 'Buyer relocated to Bengaluru' : null, refund_amount: status === 'Cancelled' ? token : null,
      created_at: dt(tokenDay, 15),
    });
    if (status === 'Cancelled') run("UPDATE units SET status = 'Available' WHERE id = ?", unitId);
    run('UPDATE leads SET site_visit_status = ? WHERE id = ?', 'Done', t.id);
    insert('lead_activities', { company_id: sunrise, lead_id: t.id, type: 'token', text: `Token ₹${token.toLocaleString('en-IN')} received — converted to client`, by_user_id: t.assignee, by_name: names[t.assignee] || 'Arjun Kapoor', created_at: dt(tokenDay, 15) });
    // schedule: token, agreement 20%, 3 construction milestones, possession
    const sched = [['Token / booking', tokenDay, 0.05], ['On agreement (20%)', tokenDay + 30, 0.15], ['Plinth (15%)', tokenDay + 90, 0.15], ['Slab 10 (20%)', tokenDay + 160, 0.2], ['Slab 20 (20%)', tokenDay + 240, 0.2], ['On possession (25%)', tokenDay + 420, 0.25]];
    sched.forEach(([label, off, pct], k) => {
      const amt = k === 0 ? token : Math.round(deal * pct / 1000) * 1000;
      const iid = insert('instalments', { company_id: sunrise, client_id: cid, label, due_date: day(off), amount: amt, sort: k });
      if (status === 'Cancelled') return;
      const paidAll = status === 'Fully paid' || status === 'Registry done';
      if (k === 0 || paidAll || (off < -3 && rnd() < 0.75)) {
        insert('receipts', { company_id: sunrise, client_id: cid, instalment_id: iid, date: day(Math.min(off + int(0, 4), 0)), amount: amt, mode: pickOne(['NEFT', 'RTGS', 'Cheque', 'UPI']), reference: `UTR${int(100000000, 999999999)}`, created_by: arjun });
      } else if (off < 0 && rnd() < 0.3) {
        insert('receipts', { company_id: sunrise, client_id: cid, instalment_id: iid, date: day(off + 2), amount: Math.round(amt / 2), mode: 'Cheque', reference: `CHQ${int(100000, 999999)}`, created_by: arjun });
      }
    });
  }

  // ---------------- Attendance (last 30 days) ----------------
  const markers = [rahul, deepa, ...tls, ...execs, pooja];
  for (let dd = -30; dd <= 0; dd++) {
    const date = new Date(d0); date.setDate(date.getDate() + dd);
    if (date.getDay() === 0) continue;
    for (const uid of markers) {
      if (dd === 0 && rnd() < 0.15) continue; // not yet marked today
      const type = weighted([['Present', 86], ['Absent', 4], ['On leave', 5], ['Half day', 5]]);
      const late = type === 'Present' && rnd() < 0.12;
      const inH = late ? 9 : 9; const inM = late ? int(46, 59) : int(5, 40);
      insert('attendance', {
        company_id: sunrise, user_id: uid, date: iso(date), type,
        check_in: ['Present', 'Half day'].includes(type) ? `${iso(date)} 0${inH}:${String(inM).padStart(2, '0')}:00` : null,
        check_out: ['Present', 'Half day'].includes(type) && dd < 0 ? `${iso(date)} ${type === 'Half day' ? 13 : int(18, 19)}:${String(int(0, 59)).padStart(2, '0')}:00` : null,
        location: ['Present', 'Half day'].includes(type) ? pickOne(['Andheri office', 'Skyline Residency site', 'Green Valley site']) : null,
        lat: 19.1197, lng: 72.8468, late: late ? 1 : 0, marked_by: uid === pooja || rnd() > 0.05 ? uid : pooja, marked_by_name: names[uid],
      });
    }
  }

  // ---------------- Leave ----------------
  const lv = (uid, type, from, to, status, reason, approver) => insert('leaves', { company_id: sunrise, user_id: uid, type, from_date: day(from), to_date: day(to), days: to - from + 1, reason, status, approver_id: approver, decided_by_name: status !== 'Pending' ? names[approver] : null, decided_at: status !== 'Pending' ? dt(from - 2) : null, created_at: dt(from - 4) });
  lv(sneha, 'Casual leave', 3, 4, 'Pending', 'Family function in Chennai', priya);
  lv(vikram, 'Sick leave', 1, 1, 'Pending', 'Fever, doctor advised rest', sanjay);
  lv(kavya, 'Earned leave', 10, 14, 'Pending', 'Annual trip', arvind);
  lv(priya, 'Casual leave', 6, 6, 'Pending', 'Personal work', rahul);
  lv(amit, 'Casual leave', -12, -11, 'Approved', 'Moving house', priya);
  lv(rohan, 'Sick leave', -8, -8, 'Approved', 'Migraine', sanjay);
  lv(manish, 'Earned leave', -20, -18, 'Rejected', 'Trip', arvind);

  // ---------------- Expenses ----------------
  const cats = ['Office food', 'Travel', 'Client visit', 'Fuel', 'Marketing', 'Other'];
  for (let i = 0; i < 90; i++) {
    const uid = pickOne([...execs, ...tls, pooja, arjun]);
    const cat = uid === arjun ? 'Marketing' : weighted([['Client visit', 30], ['Travel', 25], ['Fuel', 20], ['Office food', 15], ['Other', 10]]);
    const st = weighted([['Submitted', 25], ['Approved', 40], ['Reimbursed', 25], ['Rejected', 10]]);
    const lead = cat === 'Client visit' ? pickOne(leadIds.slice(0, 100)) : null;
    insert('expenses', { company_id: sunrise, user_id: uid, date: day(-int(0, 40)), category: cat, amount: cat === 'Marketing' ? int(15, 60) * 1000 : int(2, 40) * 100, description: { 'Client visit': 'Cab for site visit with client', Travel: 'Auto/cab to Thane site', Fuel: 'Bike fuel – field visits', 'Office food': 'Team lunch', Marketing: 'Facebook ads – Skyline', Other: 'Printing brochures' }[cat], mapped_type: lead ? 'lead' : 'office', lead_id: lead, status: st, approver_id: st !== 'Submitted' ? arjun : null, decided_by_name: st !== 'Submitted' ? 'Arjun Kapoor' : null, reject_reason: st === 'Rejected' ? 'Bill not attached' : null });
  }

  // ---------------- Admin requests & reception log ----------------
  const reqs = [[pooja, 'Stationery', 'Visiting cards for 3 new joiners', 4500, 'Pending'], [amit, 'Petty cash', 'Site-visit refreshments for weekend', 3000, 'Pending'], [pooja, 'IT issue', 'Front desk printer not working', null, 'Approved'], [karan, 'Visitor pass', 'Pass for builder meeting at BKC', null, 'Completed'], [sneha, 'Petty cash', 'Courier of agreements', 1200, 'Rejected']];
  for (const [uid, cat, desc, amt, st] of reqs) insert('admin_requests', { company_id: sunrise, user_id: uid, category: cat, description: desc, amount: amt, status: st, approver_id: st !== 'Pending' ? meera : null, decided_by_name: st !== 'Pending' ? 'Meera Kapoor' : null, created_at: dt(-int(0, 6), int(10, 17)) });
  for (let i = 0; i < 8; i++) insert('appointments', { company_id: sunrise, visitor_name: `${pickOne(FIRST)} ${pickOne(LAST)}`, mobile: initialsMobile(), purpose: pickOne(['Walk-in enquiry', 'Agreement signing', 'Payment', 'Meeting']), project_id: pickOne(projList), met_with: pickOne(execs), in_time: dt(-int(0, 3), int(10, 16), 0), out_time: rnd() < 0.7 ? dt(0, 17, 0) : null, created_by: pooja });

  // ---------------- Payments (platform revenue) ----------------
  const gst = 18; let invoice = 1;
  for (const [idx, cid] of companyIds.entries()) {
    const c = get('SELECT * FROM companies WHERE id = ?', cid);
    if (c.plan_id === pFree) continue;
    let start = new Date(c.plan_start);
    for (let k = 0; k < 3 && start > new Date(day(-365)); k++) {
      const list = plans[c.plan_id].prices[String(c.plan_months)] || 0;
      const disc = c.plan_id === pGold || c.plan_id === pPrem ? Math.round(list * 0.3) : 0;
      const tax = Math.round((list - disc) * gst / 100);
      insert('payments', { company_id: cid, plan_id: c.plan_id, months: c.plan_months, list_price: list, discount: disc, tax, amount: list - disc + tax, method: pickOne(['UPI', 'Card', 'Net banking', 'UPI AutoPay']), txn_id: `pay_${Math.random().toString(36).slice(2, 16)}`, status: 'Success', invoice_no: `REG/26-27/${String(invoice++).padStart(4, '0')}`, created_at: `${iso(start)} ${int(10, 18)}:${int(10, 59)}:00` });
      start.setMonth(start.getMonth() - c.plan_months);
      if (idx > 3) break;
    }
  }
  // spread extra history across the year for the revenue trend
  for (let m = 0; m < 60; m++) {
    const cid = pickOne(companyIds.slice(1, 9)); const pid = pickOne([pBasic, pGold, pBasic]); const months = pickOne([3, 6, 12]);
    const list = plans[pid].prices[String(months)] || 12000; const tax = Math.round(list * 0.18);
    insert('payments', { company_id: cid, plan_id: pid, months, list_price: list, discount: 0, tax, amount: list + tax, method: pickOne(['UPI', 'Card', 'Net banking']), txn_id: `pay_${Math.random().toString(36).slice(2, 16)}`, status: weighted([['Success', 88], ['Failed', 7], ['Refunded', 2], ['Pending', 3]]), invoice_no: `REG/26-27/${String(invoice++).padStart(4, '0')}`, created_at: `${day(-int(0, 360))} ${int(10, 18)}:${int(10, 59)}:00` });
  }
  run("UPDATE payments SET invoice_no = NULL WHERE status != 'Success'");

  // ---------------- Tickets ----------------
  const tk = (cid, by, byName, cat, pri, subject, status, daysAgo, assignee) => {
    const id = insert('tickets', { company_id: cid, raised_by: by, raised_by_name: byName, category: cat, priority: pri, subject, description: subject + '. Please check and advise.', status, assignee_id: assignee, created_at: dt(-daysAgo, 11), updated_at: dt(-Math.max(daysAgo - 1, 0), 15) });
    run('UPDATE tickets SET code = ? WHERE id = ?', `TKT-${1040 + id}`, id);
    if (status !== 'New') insert('ticket_events', { ticket_id: id, kind: 'status', status, remark: { Open: 'Looking into it', 'In progress': 'Reproduced, fix in progress', Fixed: 'Fixed in today’s release', Noted: 'Added to roadmap', Closed: 'Resolved' }[status] || 'Updated', by_name: 'Anjali Rao', by_side: 'platform', created_at: dt(-Math.max(daysAgo - 1, 0), 15) });
    return id;
  };
  tk(sunrise, arjun, 'Arjun Kapoor', 'Bug', 'High', 'Lead import fails for files above 5,000 rows', 'In progress', 2, anjali);
  tk(sunrise, rahul, 'Rahul Mehta', 'Feature request', 'Medium', 'Add Gujarati language option', 'Noted', 9, anjali);
  tk(sunrise, pooja, 'Pooja Nair', 'Account', 'Low', 'Change company logo on invoices', 'New', 0, null);
  const others = [['Bug', 'Critical', 'Payment page shows error after UPI success', 'Open'], ['Billing', 'High', 'Invoice GSTIN is wrong', 'New'], ['Bug', 'Medium', 'Attendance selfie not uploading on iOS', 'In progress'], ['Feature request', 'Low', 'Export leads to Excel with custom columns', 'New'], ['Account', 'Medium', 'Need to add 2 more directors', 'Fixed'], ['Other', 'Low', 'How to set week-offs?', 'Closed'], ['Bug', 'High', 'Follow-up reminder not received', 'Open'], ['Billing', 'Medium', 'Autopay mandate failed', 'New']];
  others.forEach(([cat, pri, subj, st], k) => { const cid = companyIds[1 + (k % 8)]; const a = get('SELECT id, name FROM users WHERE company_id = ? ORDER BY id LIMIT 1', cid); tk(cid, a.id, a.name, cat, pri, subj, st, int(0, 12), st === 'New' ? null : anjali); });

  // ---------------- Notifications ----------------
  const nc = (uid, type, title, body, link, read = 0, ago = 0) => insert('notifications', { user_type: 'company', user_id: uid, company_id: sunrise, type, title, body, link, read, created_at: dt(-ago, 10 + (uid % 7)) });
  const tokenClient = get('SELECT id, name FROM clients WHERE company_id = ? ORDER BY id LIMIT 1', sunrise);
  for (const uid of [arjun, meera]) {
    nc(uid, 'token_received', 'Token received — new client', `${tokenClient?.name || 'Rajesh Nair'} · Skyline Residency · ₹5,00,000`, `/clients/${tokenClient?.id || 1}`);
    nc(uid, 'leave_request', 'Leave request', 'Sneha Iyer · Casual leave · 2 days', '/leave');
    nc(uid, 'expense_request', 'Expense submitted', 'Amit Verma · Client visit · ₹1,850', '/expenses');
    nc(uid, 'plan_expiry', 'Your Gold plan renews in 42 days', 'Autopay is on — no action needed', '/subscription', 1, 1);
    nc(uid, 'ticket_update', 'Ticket TKT-1041 is In progress', 'Lead import fails for files above 5,000 rows', '/support', 0, 1);
  }
  for (const uid of execs) {
    const l = get('SELECT id, name FROM leads WHERE assignee_id = ? ORDER BY id LIMIT 1', uid);
    if (l) { nc(uid, 'lead_assigned', 'New lead assigned', `${l.name} · Skyline Residency`, `/leads/${l.id}`); nc(uid, 'followup_due', 'Follow-up due today', `${l.name} · 4:30 PM`, `/leads/${l.id}`); }
  }
  for (const uid of [rahul, priya, sanjay, arvind, deepa]) { nc(uid, 'leave_request', 'Leave request from your team', 'Pending your approval', '/leave'); nc(uid, 'attendance_missing', '2 people have not marked attendance', 'Today, 10:15 AM', '/attendance'); }
  nc(pooja, 'attendance_missing', '3 employees have not checked in', 'Mark on their behalf if they are on site', '/attendance');
  for (const pid of [vivek, anjali]) {
    const np = (type, title, body, link, read = 0, ago = 0) => insert('notifications', { user_type: 'platform', user_id: pid, type, title, body, link, read, created_at: dt(-ago, 11) });
    np('new_subscription', 'New subscription', 'Sunrise Realty bought Gold · 1 year', '/sa/payments');
    np('payment_failed', 'Payment failed', 'Keystone Realtors · Gold · UPI', '/sa/payments');
    np('new_ticket', 'New ticket TKT-1043', 'Pooja Nair · Change company logo on invoices', '/sa/tickets');
    np('plan_expiry', 'Prime Homes Brokers plan expires tomorrow', 'Autopay off — send a reminder', `/sa/customers/${companyIds[1]}`, 1, 1);
  }

  // ---------------- Audit samples ----------------
  insert('audit_logs', { company_id: sunrise, actor_type: 'company', actor_id: arjun, actor_name: 'Arjun Kapoor', action: 'export', entity: 'leads', details: JSON.stringify({ records: 1240 }), created_at: dt(-2, 16) });
  insert('data_logs', { company_id: sunrise, kind: 'import', module: 'leads', records: 312, file_name: 'facebook-leads-nov.csv', by_name: 'Pooja Nair', created_at: dt(-5, 12) });

  db.exec('COMMIT');
  db.exec('PRAGMA foreign_keys = ON;');
  console.log(`Seeded: ${all('SELECT COUNT(*) n FROM companies')[0].n} companies, ${all('SELECT COUNT(*) n FROM leads')[0].n} leads, ${all('SELECT COUNT(*) n FROM clients')[0].n} clients.`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  seed();
  console.log(`Database: ${DB_FILE}`);
  void fs;
}
