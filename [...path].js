"use strict";
const crypto=require("crypto"),{Pool}=require("pg");
const URL_DB=process.env.DATABASE_URL||"",TTL=7*864e5;
const pool=global._phdPool||(global._phdPool=new Pool({connectionString:URL_DB,max:3,ssl:/localhost|127\.0\.0\.1/.test(URL_DB)?false:{rejectUnauthorized:false}}));
const q=(s,p)=>pool.query(s,p).then(r=>r.rows);
const EMAIL=/^\S+@\S+\.\S+$/,okd=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&!isNaN(new Date(d));
const hash=p=>{const s=crypto.randomBytes(16);return s.toString("hex")+":"+crypto.scryptSync(p,s,64).toString("hex")};
const check=(p,h)=>{const [s,k]=h.split(":"),b=crypto.scryptSync(p,Buffer.from(s,"hex"),64),a=Buffer.from(k,"hex");return a.length===b.length&&crypto.timingSafeEqual(a,b)};
const DUMMY=hash("x"),today=()=>new Date().toISOString().slice(0,10);
const addYears=(d,n)=>{const v=new Date(d);v.setUTCFullYear(v.getUTCFullYear()+n);return v.toISOString().slice(0,10)};
let ready=null;
function init(){return ready||(ready=(async()=>{
await pool.query(`CREATE TABLE IF NOT EXISTS users(id SERIAL PRIMARY KEY,code TEXT UNIQUE,role TEXT NOT NULL,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,pw TEXT NOT NULL,dept TEXT DEFAULT '—',title TEXT DEFAULT 'Title pending',prog INTEGER DEFAULT 0,reg TEXT,viva TEXT,status TEXT DEFAULT 'Active');
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,uid INTEGER NOT NULL,exp BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS activity(id SERIAL PRIMARY KEY,d TEXT,uid INTEGER,who TEXT,act TEXT,note TEXT);
CREATE TABLE IF NOT EXISTS attempts(k TEXT,t BIGINT)`);
const E=process.env;
for(const [role,name,email,pw] of [["admin","Administrator",E.ADMIN_EMAIL||"admin@portal.com",E.ADMIN_PASSWORD||"Admin@123"],["supervisor","Supervisor",E.SUPERVISOR_EMAIL||"supervisor@portal.com",E.SUPERVISOR_PASSWORD||"Supervisor@123"]])
 if(!(await q("SELECT 1 FROM users WHERE role=$1",[role])).length)await q("INSERT INTO users(role,name,email,pw) VALUES($1,$2,$3,$4) ON CONFLICT (email) DO NOTHING",[role,name,email.toLowerCase(),hash(pw)]);
})().catch(e=>{ready=null;throw e}))}
async function addScholar(o,c){const run=c?c.query.bind(c):pool.query.bind(pool),reg=o.reg||today();
for(let i=0;i<6;i++){try{const n=(await run("SELECT COALESCE(MAX(CAST(SUBSTR(code,4) AS INTEGER)),0)+1 AS n FROM users WHERE role='scholar'")).rows[0].n;
return (await run("INSERT INTO users(code,role,name,email,pw,dept,title,prog,reg,viva) VALUES($1,'scholar',$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id",["PHD"+String(n).padStart(3,"0"),o.name,o.email,o.pw,o.dept||"—",o.title||"Title pending",o.prog||0,reg,o.viva||addYears(reg,4)])).rows[0].id}
catch(e){if(!(e.code=="23505"&&/code/.test(e.constraint||e.detail||""))||i==5)throw e}}}
function parseCsv(t){const rows=[];let r=[],f="",qt=false;for(let i=0;i<t.length;i++){const c=t[i];if(qt){if(c=='"'){if(t[i+1]=='"'){f+='"';i++}else qt=false}else f+=c}else if(c=='"')qt=true;else if(c==","){r.push(f);f=""}else if(c=="\n"||c=="\r"){if(c=="\r"&&t[i+1]=="\n")i++;r.push(f);f="";rows.push(r);r=[]}else f+=c}if(f!==""||r.length){r.push(f);rows.push(r)}return rows.filter(r=>r.some(x=>x.trim()))}
async function doImport(b){const rows=parseCsv(String(b.csv||"").replace(/^\uFEFF/,""));if(!rows.length)return{error:"The file is empty."};
const H=rows[0].map(x=>x.trim()),REQ=["Scholar_Name","Email","Department","Registration_Date","Research_Progress_Percent"],miss=REQ.filter(c=>!H.includes(c));
if(miss.length)return{error:"Missing mandatory columns: "+miss.join(", ")};
const seen=new Set(),ok=[],bad=[];let existing=0,fresh=0;
for(let i=1;i<rows.length;i++){const r=rows[i],o={};H.forEach((h,k)=>o[h]=(r[k]||"").trim());const e=[];REQ.forEach(c=>{if(!o[c])e.push(c+" is empty")});
const em=o.Email.toLowerCase();if(o.Email&&!EMAIL.test(em))e.push("Invalid email");if(em){if(seen.has(em))e.push("Duplicate email in file");seen.add(em)}
["Registration_Date","Expected_Viva_Date"].forEach(c=>{if(o[c]&&!okd(o[c]))e.push(c+" must be YYYY-MM-DD")});
const p=o.Research_Progress_Percent;if(p&&(isNaN(+p)||+p<0||+p>100))e.push("Progress must be 0 to 100");
const ex=em&&EMAIL.test(em)?(await q("SELECT id,role FROM users WHERE email=$1",[em]))[0]:null;if(ex&&ex.role!="scholar")e.push("Email belongs to a staff account");
if(e.length){bad.push({row:i+1,email:o.Email,e});continue}o.Email=em;ex?existing++:fresh++;ok.push({o,ex})}
const res={total:ok.length+bad.length,fresh,existing,bad};if(!b.commit)return res;
const created=[];let updated=0,skipped=0;const c=await pool.connect();
try{await c.query("BEGIN");for(const{o,ex}of ok){const reg=o.Registration_Date,viva=o.Expected_Viva_Date||addYears(reg,4),prog=Math.round(+o.Research_Progress_Percent);
if(ex){if(b.mode!="update"){skipped++;continue}await c.query("UPDATE users SET name=$1,dept=$2,prog=$3,reg=$4,viva=$5,title=COALESCE(NULLIF($6,''),title) WHERE id=$7",[o.Scholar_Name,o.Department,prog,reg,viva,o.Research_Title||"",ex.id]);updated++}
else{const t=crypto.randomBytes(6).toString("base64url");await addScholar({name:o.Scholar_Name,email:o.Email,pw:hash(t),dept:o.Department,title:o.Research_Title,prog,reg,viva},c);created.push([o.Email,t])}}
await c.query("COMMIT")}catch(e){await c.query("ROLLBACK").catch(()=>{});return{error:"Import failed: "+e.message}}finally{c.release()}
return{...res,created,updated,skipped,invalid:bad.length}}
const cookie=req=>Object.fromEntries((req.headers.cookie||"").split(";").map(x=>x.trim().split("=")).filter(x=>x[0]));
const secure=req=>process.env.VERCEL||req.headers["x-forwarded-proto"]=="https"?"; Secure":"";
async function sessUser(req){const id=cookie(req).sid;if(!id)return null;const s=(await q("SELECT uid,exp FROM sessions WHERE id=$1",[id]))[0];if(!s||+s.exp<Date.now())return null;return (await q("SELECT * FROM users WHERE id=$1",[s.uid]))[0]||null}
async function startSession(req,uid){const id=crypto.randomBytes(32).toString("hex");await q("DELETE FROM sessions WHERE exp<$1",[Date.now()]);await q("INSERT INTO sessions(id,uid,exp) VALUES($1,$2,$3)",[id,uid,Date.now()+TTL]);return{"Set-Cookie":`sid=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${TTL/1000}${secure(req)}`}}
const pub=r=>({uid:r.id,id:r.code,name:r.name,email:r.email,dept:r.dept,title:r.title,prog:r.prog,reg:r.reg,viva:r.viva,status:r.status});
function send(res,c,o,h){res.statusCode=c;res.setHeader("Content-Type","application/json");res.setHeader("Cache-Control","no-store");for(const k in h||{})res.setHeader(k,h[k]);res.end(JSON.stringify(o))}
async function route(req,res,p){const M=req.method;
if(M!="GET"&&!(req.headers["content-type"]||"").includes("application/json"))return send(res,415,{error:"JSON required."});
const b=M=="GET"?{}:(req.body&&typeof req.body=="object"?req.body:{});const U=await sessUser(req);
if(p=="/api/register"&&M=="POST"){const name=String(b.name||"").trim(),email=String(b.email||"").trim().toLowerCase(),pw=String(b.password||"");
if(!name||!email||!pw)return send(res,400,{error:"Please fill in every field."});if(!EMAIL.test(email))return send(res,400,{error:"Enter a valid email address."});if(pw.length<8)return send(res,400,{error:"Password must be at least 8 characters."});
if((await q("SELECT 1 FROM users WHERE email=$1",[email])).length)return send(res,409,{error:"An account with this email already exists. Please log in instead."});
let id;try{id=await addScholar({name,email,pw:hash(pw)})}catch(e){if(e.code=="23505")return send(res,409,{error:"An account with this email already exists. Please log in instead."});throw e}
return send(res,200,{ok:1},await startSession(req,id))}
if(p=="/api/login"&&M=="POST"){const email=String(b.email||"").trim().toLowerCase(),ip=String(req.headers["x-forwarded-for"]||"").split(",")[0].trim(),k=ip+"|"+email;
await q("DELETE FROM attempts WHERE t<$1",[Date.now()-9e5]);if(Number((await q("SELECT COUNT(*) AS c FROM attempts WHERE k=$1",[k]))[0].c)>=10)return send(res,429,{error:"Too many attempts. Try again in 15 minutes."});
const u=(await q("SELECT * FROM users WHERE email=$1",[email]))[0],good=check(String(b.password||""),u?u.pw:DUMMY)&&u&&u.role===b.role;
if(!good){await q("INSERT INTO attempts(k,t) VALUES($1,$2)",[k,Date.now()]);return send(res,401,{error:"Incorrect email or password for this role."})}
return send(res,200,{ok:1},await startSession(req,u.id))}
if(p=="/api/logout"&&M=="POST"){const id=cookie(req).sid;if(id)await q("DELETE FROM sessions WHERE id=$1",[id]);return send(res,200,{ok:1},{"Set-Cookie":"sid=; HttpOnly; Path=/; Max-Age=0"})}
if(!U)return send(res,401,{error:"Not signed in."});const adm=U.role=="admin";
if(p=="/api/data"&&M=="GET"){const me={uid:U.id,role:U.role,name:U.name,email:U.email},A=r=>[r.d,r.who,r.act,r.note];
if(U.role=="scholar")return send(res,200,{me,scholars:[pub(U)],activity:(await q("SELECT * FROM activity WHERE uid=$1 ORDER BY id DESC LIMIT 20",[U.id])).map(A)});
return send(res,200,{me,scholars:(await q("SELECT * FROM users WHERE role='scholar' ORDER BY id")).map(pub),activity:(await q("SELECT * FROM activity ORDER BY id DESC LIMIT 50")).map(A),supervisors:adm?await q("SELECT id,name,email FROM users WHERE role='supervisor' ORDER BY id"):[]})}
if(p=="/api/password"&&M=="POST"){const n=String(b.next||"");if(!check(String(b.old||""),U.pw))return send(res,400,{error:"Current password is incorrect."});if(n.length<8)return send(res,400,{error:"New password must be at least 8 characters."});await q("UPDATE users SET pw=$1 WHERE id=$2",[hash(n),U.id]);return send(res,200,{ok:1})}
if(p=="/api/report"&&M=="POST"&&U.role=="scholar"){const w=String(b.work||"").trim().slice(0,2000);if(!w)return send(res,400,{error:"Please describe the work completed."});await q("INSERT INTO activity(d,uid,who,act,note) VALUES($1,$2,$3,$4,$5)",[today(),U.id,U.name,String(b.activity||"").slice(0,60)+" · "+String(b.month||"").slice(0,40),w]);return send(res,200,{ok:1})}
if(!adm)return send(res,403,{error:"Admin access required."});
let m;
if(p=="/api/scholars"&&M=="DELETE"){await q("DELETE FROM sessions WHERE uid IN(SELECT id FROM users WHERE role='scholar')");await q("DELETE FROM activity");await q("DELETE FROM users WHERE role='scholar'");return send(res,200,{ok:1})}
if((m=p.match(/^\/api\/scholars\/(\d+)$/))){const t=(await q("SELECT id FROM users WHERE id=$1 AND role='scholar'",[+m[1]]))[0];if(!t)return send(res,404,{error:"Scholar not found."});
if(M=="DELETE"){await q("DELETE FROM sessions WHERE uid=$1",[t.id]);await q("DELETE FROM activity WHERE uid=$1",[t.id]);await q("DELETE FROM users WHERE id=$1",[t.id]);return send(res,200,{ok:1})}
if(M=="PATCH"){const prog=Math.min(100,Math.max(0,Math.round(+b.prog)||0));await q("UPDATE users SET dept=$1,prog=$2 WHERE id=$3",[String(b.dept||"").trim().slice(0,80)||"—",prog,t.id]);return send(res,200,{ok:1})}}
if(p=="/api/supervisors"&&M=="POST"){const name=String(b.name||"").trim(),email=String(b.email||"").trim().toLowerCase(),pw=String(b.password||"");
if(!name||!EMAIL.test(email))return send(res,400,{error:"Enter a name and a valid email."});if(pw.length<8)return send(res,400,{error:"Password must be at least 8 characters."});
if((await q("SELECT 1 FROM users WHERE email=$1",[email])).length)return send(res,409,{error:"That email is already in use."});
await q("INSERT INTO users(role,name,email,pw) VALUES('supervisor',$1,$2,$3)",[name,email,hash(pw)]);return send(res,200,{ok:1})}
if((m=p.match(/^\/api\/supervisors\/(\d+)$/))&&M=="DELETE"){await q("DELETE FROM sessions WHERE uid=$1",[+m[1]]);await q("DELETE FROM users WHERE id=$1 AND role='supervisor'",[+m[1]]);return send(res,200,{ok:1})}
if(p=="/api/import"&&M=="POST")return send(res,200,await doImport(b));
send(res,404,{error:"Not found."})}
module.exports=async(req,res)=>{try{if(!URL_DB)return send(res,500,{error:"DATABASE_URL is not set on the server."});await init();await route(req,res,new URL(req.url,"http://x").pathname)}catch(e){console.error(e);if(!res.headersSent)send(res,500,{error:"Server error."})}};
