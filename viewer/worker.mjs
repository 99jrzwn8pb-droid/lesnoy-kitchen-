import box from '../viewer-crypto.js';

const root='https://api.github.com/repos/99jrzwn8pb-droid/-lesnoy-kitchen';
const audienceFormat=/^[a-f0-9]{64}$/;
const teamFormat=/^https:\/\/[a-z\d][a-z\d-]*\.cloudflareaccess\.com$/i;
const staticPaths=new Set(['/','/index.html','/reader.css','/reader.js','/core.js','/timesheet-core.js','/viewer-crypto.js']);
const sec={
  'Cache-Control':'private, no-store, max-age=0',
  'Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff',
  'X-Frame-Options':'DENY',
  'X-Robots-Tag':'noindex, nofollow',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
};
const reply=(status,body=null,headers={})=>new Response(body,{status,headers:{...sec,...headers}});
const decode=(s)=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),x=>x.charCodeAt(0));
const readPart=s=>JSON.parse(new TextDecoder().decode(decode(s)));
let cached=null;
async function keys(team,fetcher,now){
  if(cached?.team===team&&cached.expires>now)return cached.keys;
  const r=await fetcher(team+'/cdn-cgi/access/certs',{redirect:'manual',signal:AbortSignal.timeout(6000)});
  if(!r.ok)throw Error('Unavailable');
  const jwks=(await r.json()).keys;
  if(!Array.isArray(jwks)||jwks.length>20)throw Error('Unavailable');
  cached={team,keys:jwks,expires:now+120};
  return jwks;
}
export async function allowed(req,env,fetcher=fetch,now=Math.floor(Date.now()/1000)){
  const team=env.ACCESS_TEAM_URL,aud=env.ACCESS_AUD;
  if(!teamFormat.test(team)||!audienceFormat.test(aud)||!env.VIEWER_EMAILS)return false;
  const approved=new Set(env.VIEWER_EMAILS.split(',').map(s=>s.trim().toLowerCase()).filter(Boolean));
  const raw=req.headers.get('Cf-Access-Jwt-Assertion')||'';
  if(raw.length>16000||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(raw))return false;
  try{
    const [head,payload,sig]=raw.split('.');const h=readPart(head),p=readPart(payload);
    if(h.alg!=='RS256'||typeof h.kid!=='string'||p.iss!==team||p.type!=='app'||!Array.isArray(p.aud)||!p.aud.includes(aud)||
      !Number.isInteger(p.exp)||p.exp<=now||!Number.isInteger(p.iat)||p.iat>now+30||
      (p.nbf!==undefined&&(!Number.isInteger(p.nbf)||p.nbf>now+30))||
      typeof p.email!=='string'||!approved.has(p.email.toLowerCase()))return false;
    const jwk=(await keys(team,fetcher,now)).find(k=>k.kid===h.kid&&k.kty==='RSA');
    if(!jwk)return false;
    const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(sig),new TextEncoder().encode(head+'.'+payload));
  }catch(_){return false;}
}
const gh=(fetcher,url,token,headers={})=>fetcher(url,{headers:{
  'Authorization':'Bearer '+token,'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'Lesnoy-Private-Viewer',...headers
},redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(6000)});
const tagFormat=/^(?:W\/)?"[a-zA-Z0-9-]{1,128}"$/;
export async function router(req,env,{fetcher=fetch,authorize=allowed}={}){
  if(req.method!=='GET')return reply(405,null,{Allow:'GET'});
  const url=new URL(req.url);
  if(url.pathname!=='/api/snapshot'){
    if(!staticPaths.has(url.pathname))return reply(404);
    // Shell contains no account or pay information. Read API still validates Access independently.
    const asset=await env.ASSETS.fetch(req),headers=new Headers(asset.headers);
    for(const [k,v] of Object.entries(sec))headers.set(k,v);
    return new Response(asset.body,{status:asset.status,headers});
  }
  if(!(await authorize(req,env,fetcher)))return reply(401);
  if(!env.GITHUB_READ_TOKEN)return reply(503);
  try{
    const meta=await gh(fetcher,root,env.GITHUB_READ_TOKEN);
    if(!meta.ok)return reply(503);
    const repo=await meta.json();
    if(repo.id!==1459104420||repo.private!==true||repo.visibility!=='private'||repo.default_branch!=='main'||repo.archived)return reply(503);
    const sent=req.headers.get('If-None-Match')||'';
    const result=await gh(fetcher,root+'/contents/'+box.file+'?ref=main',env.GITHUB_READ_TOKEN,{
       'Accept':'application/vnd.github.raw+json',...(tagFormat.test(sent)?{'If-None-Match':sent}:{})
    });
    if(result.status===304&&tagFormat.test(sent))return reply(304,null,{ETag:sent});
    if(result.status===404)return reply(404);
    if(!result.ok)return reply(503);
    const content=await result.text();
    if(content.length>950000||!box.valid(JSON.parse(content)))return reply(502);
    const tag=result.headers.get('etag')||'';
    return reply(200,content,{'Content-Type':'application/json; charset=utf-8',...(tagFormat.test(tag)?{ETag:tag}:{})});
  }catch(_){return reply(503);}
}
export default {fetch: (req,env)=>router(req,env)};
