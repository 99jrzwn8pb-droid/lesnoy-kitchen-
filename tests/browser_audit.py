#!/usr/bin/env python3
"""Synthetic end-to-end private channel and large-table audit. No real device claim."""
import argparse,base64,json,os,time
from datetime import datetime,timedelta,timezone
from pathlib import Path
os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH','/tmp/lesnoy-browsers')
if Path('/tmp/lesnoy-webkit-libs/root').is_dir():os.environ.setdefault('PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS','1')
from playwright.sync_api import sync_playwright
W='lesnoy-kitchen:v1';T='lesnoy-kitchen:timesheet:v1';D='3747f287-951f-4ac3-8ceb-d5fef0b921ad'
def run(browser,url):
 print(browser.browser_type.name+': synthetic audit started',flush=True)
 c=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,service_workers='block')
 page=c.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(url,wait_until='networkidle')
 seed=page.evaluate('''() => {const s=LesnoyCore.createState('2026-12-07'),b=LesnoyTimesheetCore.createBook('2026-12');s.employees=[{id:'p',name:'Тестовый повар',phone:'',department:'hot'}];b.roster=[{id:'p',name:'Тестовый повар',role:'Повар'}];b.people.p={type:'shift',rate:5000};return {s,b};}''')
 files={'timesheet-device.json':{'v':1,'device':D},'timesheet-inbox.json':{'v':8,'id':'cf205712-b915-408f-9bea-81461fa630ba','device':D,'expires':(datetime.now(timezone.utc)+timedelta(minutes=5)).isoformat(timespec='milliseconds').replace('+00:00','Z'),'ngEdits':[['Тестовый повар','2026-12-12',None,[1.5,True]]]}}
 writes=[];requests=[]
 def api(route):
  req=route.request;path=req.url.split('/contents/')[-1].split('?')[0];requests.append((req.method,path))
  cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,content-type,x-github-api-version','Access-Control-Allow-Methods':'GET,PUT,OPTIONS'}
  if req.method=='OPTIONS':route.fulfill(status=204,headers=cors);return
  if '/contents/' not in req.url:route.fulfill(headers=cors,json={'id':1459104420,'private':True,'visibility':'private','default_branch':'main'});return
  if req.method=='PUT':
   payload=req.post_data_json;raw=base64.b64decode(payload['content']).decode();files[path]=raw;writes.append(path);route.fulfill(headers=cors,json={'content':{'sha':'saved'}});return
  if path not in files:route.fulfill(status=404,headers=cors,json={});return
  raw=files[path] if isinstance(files[path],str) else json.dumps(files[path],ensure_ascii=False)
  route.fulfill(headers=cors,json={'path':path,'type':'file','encoding':'base64','sha':'fixture','content':base64.b64encode(raw.encode()).decode()})
 c.route('https://api.github.com/**',api)
 page.evaluate('''([s,b,d])=>{localStorage.setItem('lesnoy-kitchen:v1',JSON.stringify(s));localStorage.setItem('lesnoy-kitchen:timesheet:v1',JSON.stringify(b));localStorage.setItem('lesnoy:remote-timesheet-device:v1',d);localStorage.setItem('lesnoy:private-shift-connection:v1','github_pat_'+'x'.repeat(30));}''',[seed['s'],seed['b'],D])
 # Simulate the installed entry. This is a browser flag, not a physical iPhone.
 c.add_init_script("Object.defineProperty(navigator,'standalone',{value:true});")
 page.goto(url.rstrip('/')+'/index.html?launch=audit',wait_until='networkidle')
 page.bring_to_front()
 try:page.wait_for_function("JSON.parse(localStorage.getItem('lesnoy:remote-timesheet-result:v1'))?.state==='applied'",timeout=45000)
 except Exception:
  print({'browser':browser.browser_type.name,'status':page.locator('.private-sync-status').text_content(),'visibility':page.evaluate('document.visibilityState'),'errors':errors,'requests':requests,'receipt':page.evaluate("localStorage.getItem('lesnoy:remote-timesheet-result:v1')")},flush=True)
  raise
 deadline=time.monotonic()+10
 while 'timesheet-outbox.json' not in writes and time.monotonic()<deadline:page.wait_for_timeout(50)
 assert 'timesheet-outbox.json' in writes,(browser.browser_type.name,writes,page.locator('.private-sync-status').text_content())
 receipt=json.loads(files['timesheet-outbox.json']);assert receipt['state']=='applied' and receipt['device']==D and receipt['section']=='timesheet-ng'
 assert 'НГ' in files['shifts.csv']
 print(browser.browser_type.name+': mock command and verified receipt passed',flush=True)
 saved=page.evaluate('LesnoyTimesheet.getBook()');assert saved['days']['p']['2026-12-12']['marked']=='ng';assert page.evaluate('LesnoySchedule.getState()')==seed['s']
 page.reload(wait_until='networkidle');assert page.evaluate("LesnoyTimesheet.getBook().days.p['2026-12-12'].value")==1.5
 page.locator('#ts-open').click()
 before_plan=page.evaluate('JSON.stringify([LesnoySchedule.getState(),LesnoyTimesheet.getBook()])')
 page.locator('#ts-fot-open').click();assert page.locator('#ts-dialog-title').text_content()=='План ФОТ'
 page.locator('[data-fot-units]').first.fill('0.5');page.locator('[data-fot-units]').first.dispatch_event('input')
 assert page.locator('[data-fot-total]').text_content()
 page.locator('#ts-dialog-close').click()
 assert page.evaluate('JSON.stringify([LesnoySchedule.getState(),LesnoyTimesheet.getBook()])')==before_plan
 page.locator('#data-menu').click();page.locator('#lesnoy-theme-toggle').click();page.locator('#close-dialog').click()
 assert page.locator('#ts-table').evaluate("e=>getComputedStyle(e).backgroundColor")=='rgb(255, 255, 255)'
 assert page.locator('meta[name=apple-mobile-web-app-capable]').get_attribute('content')=='yes'
 # Disable the test transport before measuring a large independent fixture.
 page.evaluate("localStorage.removeItem('lesnoy:private-shift-connection:v1');localStorage.removeItem('lesnoy:remote-timesheet-device:v1');")
 page.evaluate('''() => {const s=LesnoyCore.createState('2026-12-07'),b=LesnoyTimesheetCore.createBook('2026-12');for(let i=0;i<200;i++){const id='p'+i,name='Тестовый сотрудник '+i;s.employees.push({id,name,phone:'',department:'hot'});b.roster.push({id,name,role:'Повар'});b.people[id]={type:'shift',rate:5000};b.days[id]={};for(let d=1;d<=31;d++)b.days[id]['2026-12-'+String(d).padStart(2,'0')]={value:[.5,1,1.5][d%3],confirmed:d%4!==0,note:''};}localStorage.setItem(LesnoyCore.STORAGE_KEY,JSON.stringify(s));localStorage.setItem(LesnoyTimesheetCore.STORAGE_KEY,JSON.stringify(b));}''')
 start=time.monotonic();page.reload(wait_until='networkidle');page.locator('#ts-open').click();page.locator('#ts-table tbody tr').last.wait_for();elapsed=time.monotonic()-start
 assert page.locator('#ts-table tbody tr').count()==200;assert elapsed<15,elapsed
 assert page.locator('#ts-body [data-frozen-edge=top] tbody tr, #ts-body [data-frozen-edge=corner] tbody tr').count()==0
 assert page.locator('#ts-body [data-frozen-edge=left] tbody tr').count()==200
 total=page.evaluate("LesnoyTimesheetCore.monthlyTotal(LesnoyTimesheet.getBook(),LesnoyTimesheetCore.employees(LesnoyTimesheet.getBook(),LesnoySchedule.getState()),'2026-12')");assert total>0
 page.set_viewport_size({'width':844,'height':390});page.wait_for_function("document.documentElement.classList.contains('landscape-sheet')")
 assert page.locator('#ts-body').bounding_box()['height']>380
 assert not errors,errors
 c.close()
 # Service-worker interception and network routing cannot be combined reliably in WebKit.
 # Verify installed-shell registration separately in a clean context with no credentials.
 shell=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
 shell.add_init_script("Object.defineProperty(navigator,'standalone',{value:true});")
 installed=shell.new_page();installed.goto(url.rstrip('/')+'/index.html?launch=audit-shell',wait_until='networkidle')
 sw=installed.evaluate("async()=>{if(!navigator.serviceWorker)return false;return await Promise.race([navigator.serviceWorker.ready.then(()=>true),new Promise(resolve=>setTimeout(()=>resolve(false),10000))]);}")
 assert sw,(browser.browser_type.name,'standalone service worker not ready');shell.close()
 return {'browser':browser.browser_type.name,'mock_chat_to_app_to_receipt':'passed','standalone_entry_and_service_worker':'emulated; passed','payroll_planner_read_only':'passed','large_table_rows':200,'large_table_cells':6200,'reload_and_open_seconds':round(elapsed,3),'landscape_and_white_table_in_night':'passed'}
if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('--url',default='http://127.0.0.1:8765');args=parser.parse_args()
 with sync_playwright() as p:
  results=[]
  for engine in ['chromium','webkit']:
   b=getattr(p,engine).launch();results.append(run(b,args.url));b.close()
  print(json.dumps(results,ensure_ascii=False,indent=2))
