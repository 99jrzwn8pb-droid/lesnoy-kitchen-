"""Two independent mobile Chromium contexts, synthetic data and mocked GitHub/Access only."""
from playwright.sync_api import sync_playwright, expect
import json, os
from urllib.request import urlopen
owner_url, viewer_url = 'http://127.0.0.1:38941', 'http://127.0.0.1:38942'
with urlopen(owner_url+'/fixture/bootstrap') as r:
    fixture=json.load(r)
with sync_playwright() as w:
    browser=w.chromium.launch(executable_path=os.getenv('TEST_CHROMIUM'), args=['--no-sandbox'])
    owner=browser.new_context(**w.devices['iPhone 13'])
    view=browser.new_context(**w.devices['iPhone 15'])
    res=view.request.get(viewer_url+'/api/snapshot');
    assert res.status==401
    view.add_cookies([{'name':'fixture_view','value':'1','url':viewer_url}])
    owner.add_init_script('''
    const f = %s;
    localStorage.setItem(f.keys[0], JSON.stringify(f.schedule));
    localStorage.setItem(f.keys[1], JSON.stringify(f.book));
    localStorage.setItem('lesnoy:private-shift-connection:v1',f.token);
    localStorage.setItem('lesnoy:private-viewer-code:v1',f.code);
    const realFetch=window.fetch.bind(window);
    window.fetch=(url,init)=>realFetch(String(url).replace('https://api.github.com/repos/99jrzwn8pb-droid/-lesnoy-kitchen', '/fixture/github'),init);
    ''' % json.dumps(fixture,ensure_ascii=False))
    writer=owner.new_page()
    writer.goto(owner_url)
    watcher=view.new_page()
    errors=[]
    watcher.on('pageerror', lambda e:errors.append(str(e)))
    watcher.goto(viewer_url)
    watcher.get_by_label('Код просмотра').fill(fixture['code'])
    watcher.get_by_role('button',name='Открыть',exact=True).click()
    expect(watcher.get_by_role('rowheader',name='Тестовый повар')).to_be_visible(timeout=25000)
    watcher.get_by_role('button',name='Табель',exact=True).click()
    expect(watcher.get_by_text('6 750 ₽ · вручную',exact=True)).to_be_visible()
    expect(watcher.get_by_text('50 000 ₽ · оклад',exact=True)).to_be_visible()
    watcher.get_by_text('Примечания · Тестовый повар').click()
    expect(watcher.get_by_text('Примечание синтетической смены',exact=False)).to_be_visible()
    watcher.bring_to_front()
    # Writer follows the existing controls; markup and logic are production code.
    writer.locator('#ts-open').evaluate('(e)=>e.click()')
    writer.locator('[data-ts-brush="1.5"]').evaluate('(e)=>e.click()')
    writer.locator('#ts-table [data-ts-person="p-test"][data-date="'+fixture['testdate']+'"]').evaluate('(e)=>e.click()')
    expect(watcher.get_by_role('cell',name='1,5 · факт')).to_be_visible(timeout=40000)
    watcher.reload()
    expect(watcher.get_by_role('rowheader',name='Тестовый повар')).to_be_visible(timeout=20000)
    watcher.get_by_role('button',name='Табель',exact=True).click()
    expect(watcher.get_by_role('cell',name='1,5 · факт')).to_be_visible()
    assert view.request.put(viewer_url+'/api/snapshot').status==405
    owner.request.get(owner_url+'/fixture/revoke')
    expect(watcher.get_by_text('Доступ закрыт.',exact=False)).to_be_visible(timeout=26000)
    assert watcher.get_by_text('6 750 ₽ · вручную',exact=True).count()==0
    assert not errors, errors
    print('PASS: denied anonymous, owner UI edit, auto refresh, reload, rate/salary/pay/notes, denied write, revoked access.')
