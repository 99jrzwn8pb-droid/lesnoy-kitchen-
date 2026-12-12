import {router} from './worker.mjs';

const cookie='__Host-lesnoy-view';
const host=/^https:\/\/[a-z0-9]{20}\.supabase\.co$/;
const uuid=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const jwt=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const tokenOf=req=>(req.headers.get('Cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookie+'='))?.slice(cookie.length+1)||'';
const cookieValue=(token,seconds)=>cookie+'='+token+'; Path=/; Max-Age='+seconds+'; HttpOnly; Secure; SameSite=Strict';
const reply=(status,data=null,other={})=>new Response(data==null?null:JSON.stringify(data),{status,headers:{
  'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...other
}});
function configured(env){
  return host.test(env.AUTH_SUPABASE_URL||'')&&/^sb_publishable_[a-zA-Z0-9_-]{20,200}$/.test(env.AUTH_PUBLISHABLE_KEY||'')
    &&uuid.test(env.VIEWER_ID||'')&&typeof env.VIEWER_EMAIL==='string'&&env.VIEWER_EMAIL.includes('@');
}
function approved(user,env){
  return user?.id===env.VIEWER_ID&&user.email?.toLowerCase()===env.VIEWER_EMAIL.trim().toLowerCase();
}
function auth(fetcher,env,path,extra={}){
  return fetcher(env.AUTH_SUPABASE_URL+'/auth/v1/'+path,{method:extra.method||'GET',headers:{
    'apikey':env.AUTH_PUBLISHABLE_KEY,'Accept':'application/json',...extra.headers
  },body:extra.body,redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(7000)});
}
async function status(req,env,fetcher){
  if(!configured(env))return false;
  const token=tokenOf(req);if(token.length>3500||!jwt.test(token))return false;
  try{
    const r=await auth(fetcher,env,'user',{headers:{authorization:'Bearer '+token}});
    if(r.status===401||r.status===403)return false;
    if(!r.ok)return null;
    return approved(await r.json(),env);
  }catch(_){return null;}
}
export async function supabaseRouter(req,env,fetcher=fetch){
  const u=new URL(req.url);
  if(u.pathname==='/api/login'||u.pathname==='/api/logout'){
    if(req.method!=='POST')return reply(405,null,{Allow:'POST'});
    if(req.headers.get('Origin')!==u.origin)return reply(403);
    if(u.pathname.endsWith('/logout'))return reply(204,null,{'Set-Cookie':cookieValue('',0)});
    if(!configured(env))return reply(503);
    if(!/^application\/json(?:;|$)/i.test(req.headers.get('Content-Type')||''))return reply(415);
    if(Number(req.headers.get('Content-Length'))>2048)return reply(413);
    try{
      const reader=req.body?.getReader();
      if(!reader)return reply(400);
      let total=0;const parts=[];
      while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>2048){await reader.cancel();return reply(413);}parts.push(value);}
      const bytes=new Uint8Array(total);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.byteLength;}
      let entry;try{entry=JSON.parse(new TextDecoder().decode(bytes));}catch(_){return reply(400);}
      const email=typeof entry?.email==='string'?entry.email.trim().toLowerCase():'';
      if(email!==env.VIEWER_EMAIL.trim().toLowerCase()||typeof entry.password!=='string'||entry.password.length<12||entry.password.length>256)return reply(401);
      const r=await auth(fetcher,env,'token?grant_type=password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password:entry.password})});
      if(r.status===429)return reply(429);
      if(!r.ok)return reply(r.status>=500?503:401);
      const a=await r.json();const token=a.access_token,seconds=Math.min(a.expires_in,43200);
      if(!approved(a.user,env)||typeof token!=='string'||token.length>3500||!jwt.test(token)||!Number.isInteger(seconds)||seconds<=0)return reply(401);
      return reply(204,null,{'Set-Cookie':cookieValue(token,seconds)});
    }catch(_){return reply(503);}
  }
  if(u.pathname==='/api/session'||u.pathname==='/api/snapshot'){
    if(req.method!=='GET')return reply(405,null,{Allow:'GET'});
    const logged=await status(req,env,fetcher);
    if(!logged)return reply(logged===null?503:401);
    if(u.pathname==='/api/session')return reply(204);
    return router(req,env,{fetcher,authorize:()=>true});
  }
  return router(req,env,{fetcher});
}
export default {fetch:(req,env)=>supabaseRouter(req,env)};
