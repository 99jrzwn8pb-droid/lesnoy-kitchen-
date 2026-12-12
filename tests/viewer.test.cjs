'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const box=require('../viewer-crypto');
const {updateViewer}=require('../private-shift-sync');
const real='https://api.github.com/repos/99jrzwn8pb-droid/-lesnoy-kitchen';
const metadata={id:1459104420,private:true,visibility:'private',default_branch:'main',archived:false};
const token='github_pat_'+ 'fake'.repeat(12);
const request=(method='GET',headers={})=>new Request('https://reader.example/api/snapshot',{method,headers});
test('encrypted full copy does not expose plaintext and wrong/corrupt codes fail',async()=>{
  const data={timesheet:{rate:5100,payout:25500,note:'fixture note'}};
  const code=box.generate();assert(box.codePattern.test(code));
  const a=await box.seal(code,JSON.stringify(data)),b=await box.seal(code,JSON.stringify(data));
  assert(box.valid(a));assert.notEqual(a.iv,b.iv);assert(!JSON.stringify(a).includes('fixture note'));
  assert.deepEqual(await box.unlock(code,a),data);
  await assert.rejects(box.unlock(box.generate(),a),/Код не подходит/);
  const bytes=Buffer.from(a.box,'base64');bytes[4]^=1;
  await assert.rejects(box.unlock(code,{...a,box:bytes.toString('base64')}),/Код не подходит/);
  await assert.rejects(box.seal(code,'x'.repeat(700001)),/большая/);
});
test('owner updates only one encrypted file, with sha conflict protection',async()=>{
  let content=Buffer.from('old envelope').toString('base64');
  const code=box.generate(),value=JSON.stringify({note:'Проба'});
  const calls=[];
  await updateViewer(async(url,init)=>{
    assert.equal(init.redirect,'error');assert.equal(init.headers.Authorization,'Bearer '+token);
    calls.push([url,init.method||'GET']);
    if(url===real)return Response.json(metadata);
    assert(url.startsWith(real+'/contents/'+box.file));
    if(init.method==='PUT'){
      const d=JSON.parse(init.body);assert.equal(d.branch,'main');assert.equal(d.sha,'existing');content=d.content;return Response.json({});
    }
    return Response.json({path:box.file,type:'file',sha:'existing',content});
  },token,box,{code,value});
  assert.equal(calls.length,4);assert.deepEqual(await box.unlock(code,JSON.parse(Buffer.from(content,'base64'))),JSON.parse(value));
  await assert.rejects(updateViewer(async(url)=>{assert.equal(url,real);return Response.json({...metadata,private:false});},token,box,{code,value}),/Закрытость/);
});
test('reader API refuses access without login, all writes and unsafe repositories',async()=>{
  const {router}=await import('../viewer/worker.mjs');
  const bomb=()=>{throw Error('must not fetch')};
  assert.equal((await router(request(),{}, {fetcher:bomb})).status,401);
  for(const method of ['POST','PUT','PATCH','DELETE','HEAD','OPTIONS'])assert.equal((await router(request(method),{}, {fetcher:bomb})).status,405);
  const env={GITHUB_READ_TOKEN:'service-fixture'};
  const authorize=()=>true;
  const got=await router(request(),env,{authorize,fetcher:async(url)=>{assert.equal(url,real);return Response.json({...metadata,private:false});}});
  assert.equal(got.status,503);
  const encrypted=await box.seal(box.generate(),'{"sample":true}');
  const ok=await router(request(),env,{authorize,fetcher:async(url,init)=>{
    assert(!init.method||init.method==='GET');assert.equal(init.redirect,'manual');assert.equal(init.headers.Authorization,'Bearer service-fixture');
    if(url===real)return Response.json(metadata);
    assert.equal(url,real+'/contents/'+box.file+'?ref=main');
    return Response.json(encrypted,{headers:{ETag:'"fixture"'}});
  }});
  assert.equal(ok.status,200);assert.equal(ok.headers.get('cache-control'),'private, no-store, max-age=0');assert.equal(ok.headers.get('etag'),'"fixture"');assert.deepEqual(await ok.json(),encrypted);
  const bad=await router(request(),env,{authorize,fetcher:async url=>url===real?Response.json(metadata):Response.json({plaintext:'do not disclose'})});
  assert.equal(bad.status,502);assert.equal(await bad.text(),'');
});
test('signed Access JWT must match approved email, issuer, audience and expiry',async()=>{
  const {allowed}=await import('../viewer/worker.mjs');
  const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const jwk=await crypto.subtle.exportKey('jwk',pair.publicKey);jwk.kid='fixture';
  const env={ACCESS_TEAM_URL:'https://fixture.cloudflareaccess.com',ACCESS_AUD:'a'.repeat(64),VIEWER_EMAILS:'viewer@example.test'};
  const now=1733000000,claims={iss:env.ACCESS_TEAM_URL,type:'app',aud:[env.ACCESS_AUD],iat:now-5,exp:now+60,email:'viewer@example.test'};
  const f=async url=>{assert.equal(url,env.ACCESS_TEAM_URL+'/cdn-cgi/access/certs');return Response.json({keys:[jwk]});};
  const part=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
  async function jwt(over={},alter=false){
    const text=part({alg:'RS256',kid:'fixture'})+'.'+part({...claims,...over});
    const sig=Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,new TextEncoder().encode(text)));
    if(alter)sig[0]^=1;
    return request('GET',{'Cf-Access-Jwt-Assertion':text+'.'+sig.toString('base64url')});
  }
  assert(await allowed(await jwt(),env,f,now));assert(!(await allowed(await jwt({email:'other@example.test'}),env,f,now)));
  assert(!(await allowed(await jwt({exp:now}),env,f,now)));assert(!(await allowed(await jwt({aud:['another']}),env,f,now)));
  assert(!(await allowed(await jwt({},true),env,f,now)));
  assert(!(await allowed(await jwt(),{...env,VIEWER_EMAILS:'other@example.test'},f,now)));
});
test('Supabase login is same-origin, pins user ID, and stores only an HttpOnly token',async()=>{
  const {supabaseRouter}=await import('../viewer/supabase-worker.mjs');
  const env={AUTH_SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co',AUTH_PUBLISHABLE_KEY:'sb_publishable_'+ 'a'.repeat(25),VIEWER_ID:'00000000-0000-0000-0000-000000000001',VIEWER_EMAIL:'fixture@example.test'};
  const user={id:env.VIEWER_ID,email:env.VIEWER_EMAIL};
  const u='https://reader.example';
  const form=(origin=u,email=env.VIEWER_EMAIL)=>new Request(u+'/api/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({email,password:'fixture-only-long-enough'})});
  const fetcher=async(path,init)=>{
    assert(path.startsWith(env.AUTH_SUPABASE_URL+'/auth/v1/'));assert.equal(init.redirect,'manual');assert.equal(init.headers.apikey,env.AUTH_PUBLISHABLE_KEY);
    if(path.endsWith('/user'))return Response.json(user);
    return Response.json({user,access_token:'header.payload.signature',expires_in:3600,refresh_token:'no-exposure'});
  };
  assert.equal((await supabaseRouter(form('https://elsewhere.test'),env,fetcher)).status,403);
  assert.equal((await supabaseRouter(form(u,'other@example.test'),env,fetcher)).status,401);
  const redirect=await supabaseRouter(form(),env,async(url,init)=>{
    assert(url.startsWith(env.AUTH_SUPABASE_URL));assert.equal(init.redirect,'manual');
    return Response.redirect('https://unrelated.example.test',302);
  });
  assert.equal(redirect.status,401);assert.equal(redirect.headers.get('location'),null);
  assert.equal((await supabaseRouter(form(),{...env,VIEWER_ID:'00000000-0000-0000-0000-000000000002'},fetcher)).status,401);
  const a=await supabaseRouter(form(),env,fetcher);
  assert.equal(a.status,204);assert.equal(await a.text(),'');assert.match(a.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict$/);
  const req=()=>new Request(u+'/api/session',{headers:{cookie:a.headers.get('set-cookie').split(';')[0]}});
  assert.equal((await supabaseRouter(req(),env,fetcher)).status,204);
  assert.equal((await supabaseRouter(req(),env,async()=>Response.json({...user,email:'wrong@example.test'}))).status,401);
  assert.equal((await supabaseRouter(new Request(u+'/api/snapshot',{method:'PUT'}),env,fetcher)).status,405);
  const logout=await supabaseRouter(new Request(u+'/api/logout',{method:'POST',headers:{Origin:u}}),env,fetcher);
  assert.equal(logout.status,204);assert.match(logout.headers.get('set-cookie'),/Max-Age=0/);
});
