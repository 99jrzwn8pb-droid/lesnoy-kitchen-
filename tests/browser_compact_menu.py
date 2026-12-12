#!/usr/bin/env python3
"""Compact menu geometry, migration and secondary actions, with synthetic data."""
import os,json,argparse
from pathlib import Path
os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH','/tmp/lesnoy-browsers')
if Path('/tmp/lesnoy-webkit-libs/root').is_dir():os.environ.setdefault('PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS','1')
from playwright.sync_api import sync_playwright
KEY='lesnoy-kitchen:menu-layout:v1'
def geometry(page):
    result=page.evaluate('''() => {
      const selectors='.topbar button,.week-toolbar button,.paint-toolbar button,.table-hint button,.ts-controls button,.ts-paint button,.ts-view-controls button';
      const list=[...document.querySelectorAll(selectors)].filter(e=>e.getBoundingClientRect().width&&e.checkVisibility());
      const overlaps=[];for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){const a=list[i].getBoundingClientRect(),b=list[j].getBoundingClientRect();if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)overlaps.push([list[i].id||list[i].textContent,list[j].id||list[j].textContent]);}
      return {overlaps,outside:list.filter(e=>{const r=e.getBoundingClientRect();return r.left<0||r.right>innerWidth+1}).map(e=>e.id),fonts:[...new Set(list.filter(e=>!e.classList.contains('square')&&e.id!=='data-menu').map(e=>getComputedStyle(e).fontSize))]};
    }''')
    assert result=={'overlaps':[],'outside':[],'fonts':['13px']},result
    if page.locator('#schedule-panel').is_visible():
        assert page.evaluate("""() => {const r=s=>document.querySelector(s).getBoundingClientRect(),p=r('.week-picker'),a=r('#prev-week'),b=r('#next-week'),d=r('.week-label');return Math.abs(a.left-p.left-(p.right-b.right))<1&&p.right-b.right<=4&&Math.abs(d.left-a.right-(b.left-d.right))<1;}"""), 'Week arrows must sit symmetrically at both pill edges without empty tail'


def organized_rows(page, monthly, drawer=False):
    result = page.evaluate("""({monthly,drawer}) => {
      const r=s=>document.querySelector(s).getBoundingClientRect();
      const eq=(a,b)=>Math.abs(a-b)<2;
      const pair=r(monthly?'#ts-undo':'#undo'), left=r(monthly?'#ts-undo-action':'#week-undo-action'), right=r(monthly?'#ts-redo-action':'#week-redo-action');
      const brush=r(monthly?'#ts-palette':'#shift-palette'), action=r(monthly?'#ts-confirm':'#edit-mode'), transfer=r(monthly?'#ts-import-week':'#sync-timesheet');
      const date=r(monthly?'.ts-month-picker':'.week-picker'), tools=r(monthly?'#ts-green-mark':'.week-shortcuts');
      const bar=r(monthly?'.ts-controls':'.week-toolbar');
      const narrow=innerWidth<761||drawer;
      const rowFits=(monthly?[date,transfer]:[date,tools,transfer]).every(x=>x.left>=bar.left-1&&x.right<=bar.right+1);
      const period=r(monthly?'#ts-month-label':'#week-range');
      const picker=r(monthly?'#ts-month':'#week-date');
      const dateRow=eq((date.top+date.bottom)/2,(transfer.top+transfer.bottom)/2)
        && date.right<=transfer.left+1 && eq((period.left+period.right)/2,(date.left+date.right)/2)
        && period.height<=date.height && picker.height>=33;
      const navigation=dateRow && (monthly
        ? eq(tools.top,action.top)&&tools.right<=action.left+1
        : narrow ? tools.top>=date.bottom-1 : eq(tools.top,transfer.top)&&date.bottom>tools.top);
      const close=drawer?r('#mobile-menu-toggle'):null, header=drawer?r('#mobile-menu .top-actions'):null;
      return {
        navigation,rowFits, dropdownInDrawer:!drawer||close.left>=header.right-1||close.bottom<=header.top+1,
        paired: eq(left.right,right.left)&&eq(left.top,right.top)&&eq(left.width,right.width)&&left.width>=37&&left.height>=37&&left.height<=39,
        actionRow: eq(action.top,pair.top)&&(!narrow||brush.bottom<=action.top+1),
        transferReachable:transfer.width>=75&&transfer.height>=37&&transfer.height<=39
      };
    }""", {'monthly':monthly,'drawer':drawer})
    assert all(result.values()), result


def shared_header_geometry(page, monthly):
    return page.evaluate("""monthly => {
      const bounds = selector => {
        const {x,y,width,height} = document.querySelector(selector).getBoundingClientRect();
        return [x,y,width,height];
      };
      return ['.topbar','.brand','#export-png','#data-menu','#ts-back','#ts-open',
        monthly?'.ts-month-picker':'.week-picker',
        monthly?'#ts-prev':'#prev-week', monthly?'#ts-next':'#next-week',
        monthly?'#ts-import-week':'#sync-timesheet'].map(bounds);
    }""", monthly)


def glass_controls(page, monthly):
    result = page.evaluate("""monthly => {
      const css = s => getComputedStyle(document.querySelector(s));
      const control = css(monthly?'#ts-prev':'#prev-week');
      const action = css(monthly?'#ts-import-week':'#sync-timesheet');
      const drawer = document.documentElement.classList.contains('landscape-sheet');
      const panelElement = document.querySelector(drawer?'#mobile-menu':monthly?'.ts-controls':'.week-toolbar');
      const panel = getComputedStyle(panelElement);
      const selected = css(monthly?'#ts-open':'#ts-back');
      const secondary = css('#data-menu');
      const history = css(monthly?'#ts-redo-action':'#week-redo-action');
      return {
        separate: control.backgroundImage!==panel.backgroundImage && control.backgroundImage===secondary.backgroundImage,
        neutral: control.backgroundImage.includes('255, 255, 255') && panel.backgroundImage.includes('237, 237, 237'),
        round: control.borderTopLeftRadius==='999px',
        actionsAlsoWhite: action.backgroundImage===control.backgroundImage,
        selected: selected.backgroundImage!==control.backgroundImage && selected.color==='rgb(255, 255, 255)',
        history: history.borderLeftWidth==='0px' && +history.opacity<1
      };
    }""", monthly)
    assert all(result.values()), result


def visual_seams(page, monthly, drawer=False):
    result = page.evaluate("""({monthly,drawer}) => {
      const by=s=>document.querySelector(s), css=e=>getComputedStyle(e);
      const paint=by(monthly?'.ts-paint':'.paint-toolbar'), zoom=by(monthly?'.ts-view-controls':'.table-hint');
      const panel=by(monthly?'#ts-panel':'#schedule-panel');
      const palette=by(monthly?'#ts-palette':'#shift-palette');
      const seam=paint.getBoundingClientRect().bottom-zoom.getBoundingClientRect().top;
      return {
        pillsFit:[...palette.querySelectorAll('button')].every(e=>e.scrollWidth<=e.clientWidth+1&&e.clientHeight>=35),
        pairedSurface:drawer||Math.abs(seam)<1 && css(paint).borderBottomLeftRadius==='0px' &&
          css(zoom).borderTopLeftRadius==='0px' && css(zoom).borderTopWidth==='1px' &&
          css(panel).borderTopColor==='rgba(0, 0, 0, 0)',
        gutterBed:drawer||(css(panel).backgroundColor===css(by('main')).backgroundColor
          && css(panel).backgroundColor==='rgb(231, 231, 231)'),
        drawerGlass:!drawer||(css(by('#mobile-menu')).backgroundColor==='rgba(0, 0, 0, 0)' && css(by('#mobile-menu')).backgroundImage.includes('radial-gradient') && css(by('#mobile-menu')).getPropertyValue('backdrop-filter').includes('blur(34px)'))
      };
    }""", {'monthly':monthly,'drawer':drawer})
    assert all(result.values()), result


def consistent_spacing(page, monthly, drawer=False):
    sample = page.evaluate("""({monthly,drawer}) => {
      const by=s=>document.querySelector(s), css=e=>getComputedStyle(e);
      const nav=by(monthly?'.ts-controls':'.week-toolbar');
      const paint=by(monthly?'.ts-paint':'.paint-toolbar');
      const zoom=by(monthly?'.ts-view-controls':'.table-hint');
      const date=by(monthly?'.ts-month-picker':'.week-picker');
      const next=by('.week-shortcuts');
      const narrow=innerWidth<761||drawer;
      const close=(a,b)=>Math.abs(a-b)<1;
      const aligned = drawer || [nav,paint,zoom].every(e=>css(e).paddingInlineStart==='8px'&&css(e).paddingInlineEnd==='8px');
      return {
        aligned,
        compact: [nav,paint,zoom].every(e=>css(e).paddingBlockStart==='6px'&&css(e).paddingBlockEnd==='6px'),
        gap:monthly||!narrow||close(next.getBoundingClientRect().top-date.getBoundingClientRect().bottom,6),
        noSeam:getComputedStyle(nav,'::before').content==='none'
      };
    }""", {'monthly':monthly,'drawer':drawer})
    assert all(sample.values()),sample


def week_grid(page):
    assert page.evaluate("""() => {
      const palette = document.querySelector('#shift-palette');
      const bounds = node => node.getBoundingClientRect();
      const items = [...palette.querySelectorAll('[data-brush]:not([data-brush=""])')].map(bounds);
      const erase = bounds(palette.querySelector('[data-brush=""]'));
      const revision = bounds(palette.querySelector('#revision-picker'));
      const near = (x,y)=>Math.abs(x-y)<1;
      const first=items.slice(0,3);
      const inLine=items.length===2&&innerWidth>=375;
      if(inLine)return [...items,erase,revision].every(item=>near(item.top,first[0].top)&&near(item.width,first[0].width)) && first[1].right<erase.left&&erase.right<revision.left;
      return first.length>0 && getComputedStyle(palette).display==='grid' &&
        first.every(item=>near(item.top,first[0].top)&&near(item.width,first[0].width)) &&
        items.every(item=>item.bottom < erase.top) && near(erase.top,revision.top) &&
        near(erase.width,revision.width) && near(first[0].left,erase.left) && near(first.at(-1).right,revision.right);
    }"""), 'Shift presets fill equal columns above the two secondary tools'


def verify_data_menu(page, monthly):
    before = page.evaluate('JSON.stringify(localStorage)')
    page.locator('#data-menu').click()
    dialog = page.locator('#editor-dialog')
    assert dialog.locator('#employee-search-open').count() == 0
    assert dialog.locator('[data-month-action=ts-extra-shifts]').count() == 0
    assert dialog.get_by_role('button', name='Синхронизация смен').is_visible()
    assert dialog.locator('[data-month-action=ts-recurring-menu]').count() == int(monthly)
    assert dialog.locator('details[open]').count() == 0
    file_button = dialog.locator('[data-month-action=ts-export]' if monthly else '#json-export')
    assert not file_button.is_visible()
    dialog.locator('#data-menu-files > summary').click()
    assert file_button.is_visible()
    assert dialog.locator('[data-month-action=ts-restore]' if monthly else '#json-import').is_visible()
    dialog.locator('#data-menu-files > summary').click()
    dialog.locator('#data-menu-settings > summary').click()
    assert dialog.locator('#layout-export').is_visible()
    if monthly:
        fact = dialog.locator('#menu-fact')
        assert fact.is_checked()
        fact.uncheck()
        assert not page.locator('#ts-brush-confirmed').is_checked()
        fact.check()
    dialog.locator('#data-menu-settings > summary').click()
    dialog.locator('#data-menu-help > summary').click()
    assert dialog.locator('#help-button').is_visible()
    assert 'передаёт смены' in dialog.locator('#data-menu-help').inner_text()
    page.locator('#close-dialog').click()
    assert page.evaluate('JSON.stringify(localStorage)') == before


def zoom_notice(page, monthly):
    viewport = page.locator('#ts-body' if monthly else '#table-scroll')
    strip = page.locator('#month-notice' if monthly else '#week-notice')
    table = page.locator('#ts-table' if monthly else '#schedule')
    prefix = 'ts-' if monthly else ''
    page.locator('#'+prefix+'zoom-fit').click()
    for _ in range(14):
        page.locator('#'+prefix+'zoom-in').click()
    # Both sections use the same live region. Keep it available for messages
    # without reserving any canvas height while it is empty.
    assert strip.bounding_box()['height'] == 0, 'Empty gray strip below the zoomed table'
    initial = viewport.bounding_box()
    viewport.evaluate("e => e.dispatchEvent(new WheelEvent('wheel', {deltaY: 100000, cancelable: true}))")
    assert abs(table.bounding_box()['y'] + table.bounding_box()['height']
               - initial['y'] - initial['height']) < 2, 'Bottom of table must remain reachable'
    page.evaluate("LesnoyNotice.show('Сохранено', 1000)")
    assert strip.locator('.toast').is_visible()
    assert strip.bounding_box()['height'] >= 38
    assert abs(viewport.bounding_box()['y'] + viewport.bounding_box()['height']
               - strip.bounding_box()['y']) < 2, 'Notice must not cover the canvas'
    page.wait_for_function("(id) => !document.getElementById(id).hasAttribute('data-message')",
                           arg='month-notice' if monthly else 'week-notice')
    assert strip.bounding_box()['height'] == 0
    assert abs(viewport.bounding_box()['height'] - initial['height']) < 1

def virtual_landscape(page, width):
    page.set_viewport_size({'width':width,'height':844})
    root=page.locator('html')
    page.wait_for_function("!document.documentElement.classList.contains('landscape-sheet')")
    baseline=page.evaluate("JSON.stringify([LesnoySchedule.getState(),LesnoyTimesheet.getBook()])")
    page.locator('#data-menu').tap()
    alternate=page.locator('#editor-dialog [data-month-action="rotate-sheet"]')
    assert alternate.is_visible() and alternate.inner_text()=='Горизонтальный режим'
    if width==320:
        alternate.tap()
    else:
        page.locator('#close-dialog').tap()
        page.locator('#rotate-sheet').tap()
    page.wait_for_function("document.documentElement.classList.contains('virtual-landscape')")
    assert page.evaluate("innerWidth < innerHeight && document.body.clientWidth > document.body.clientHeight")
    page.locator('#mobile-menu-toggle').tap()
    drawer=page.locator('#mobile-menu')
    for theme in ['day','night']:
        root.evaluate('(e,theme) => {if(theme==="night")e.dataset.lesnoyTheme=theme;else delete e.dataset.lesnoyTheme}',theme)
        gloss=drawer.evaluate('''e => {
          const s=getComputedStyle(e);
          return [s.backgroundColor,s.getPropertyValue('backdrop-filter')||s.getPropertyValue('-webkit-backdrop-filter'),s.backgroundImage]
        }''')
        assert gloss[0]=='rgba(0, 0, 0, 0)' and 'blur(34px)' in gloss[1] and 'radial-gradient' in gloss[2], (theme,gloss)
    root.evaluate('e => delete e.dataset.lesnoyTheme')
    page.locator('#data-menu').tap()
    dialog=page.locator('#editor-dialog')
    glass_dialog(dialog)
    assert dialog.evaluate("""e=>{const r=e.getBoundingClientRect();return r.left>=-1 && r.right<=innerWidth+1 && r.top>=-1 && r.bottom<=innerHeight+1 && Math.abs(r.width-e.offsetHeight)<1 && Math.abs(r.height-e.offsetWidth)<1;}""")
    page.locator('#close-dialog').tap()
    page.locator('#ts-open').tap()
    assert page.locator('#mobile-menu').is_hidden()
    assert page.locator('#ts-panel').is_visible()
    table=page.locator('#ts-body')
    assert table.evaluate('e=>e.clientWidth>e.clientHeight')
    page.locator('#mobile-menu-toggle').tap()
    for _ in range(10):page.locator('#ts-zoom-in').tap()
    page.locator('#mobile-menu-toggle').tap()
    surface=page.locator('#ts-surface')
    start=surface.evaluate("e => new DOMMatrix(getComputedStyle(e).transform).m41")
    table.evaluate("""e => {
      const b=e.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;
      for(const [kind,dy,buttons] of [['pointerdown',0,1],['pointermove',-75,1],['pointerup',-75,0]])
        e.dispatchEvent(new PointerEvent(kind,{clientX:x,clientY:y+dy,pointerId:22,pointerType:'touch',buttons,bubbles:true,cancelable:true}));
    }""")
    assert surface.evaluate("e => new DOMMatrix(getComputedStyle(e).transform).m41")<start
    page.locator('#mobile-menu-toggle').tap()
    page.locator('#rotate-sheet').tap()
    assert page.locator('#ts-panel').is_visible()
    assert page.locator('#mobile-menu').is_hidden()
    assert page.evaluate("!document.documentElement.classList.contains('virtual-landscape')")
    assert page.evaluate("JSON.stringify([LesnoySchedule.getState(),LesnoyTimesheet.getBook()])")==baseline


def fast_interaction_checks(page):
    result=page.evaluate("""() => {
      const q = s=>document.querySelector(s), get=s=>document.querySelector(s).firstElementChild;
      q('#ts-back').click();
      const weekly=get('#schedule-body'), weekBefore=JSON.stringify(LesnoySchedule.getState());
      const weeklyBrush=q('#shift-palette [data-brush]');
      weeklyBrush.click();
      const weekPreserved=weekly===get('#schedule-body')&&weeklyBrush.getAttribute('aria-pressed')==='true';
      weeklyBrush.click();
      const weekUnchanged=weekBefore===JSON.stringify(LesnoySchedule.getState())&&weeklyBrush.getAttribute('aria-pressed')==='false';
      q('#ts-open').click();
      const monthly=get('#ts-table tbody'), monthBefore=JSON.stringify(LesnoyTimesheet.getBook());
      const monthlyBrush=q('#ts-palette [data-ts-brush="1"]'), mark=q('#ts-green-mark');
      monthlyBrush.click();
      const monthPreserved=monthly===get('#ts-table tbody')&&monthlyBrush.getAttribute('aria-pressed')==='true';
      mark.click();
      const marked=monthPreserved&&monthly===get('#ts-table tbody')&&mark.getAttribute('aria-pressed')==='true'&&monthlyBrush.getAttribute('aria-pressed')==='false';
      mark.click();
      const monthUnchanged=monthBefore===JSON.stringify(LesnoyTimesheet.getBook())&&mark.getAttribute('aria-pressed')==='false';
      const noStartupExcel=typeof ExcelJS==='undefined'&&!Array.from(document.scripts).some(x=>x.src.includes('/vendor/exceljs'));
      return {weekPreserved,weekUnchanged,monthPreserved,marked,monthUnchanged,noStartupExcel};
    }""")
    assert all(result.values()), result


def glass_dialog(dialog):
    assert dialog.is_visible()
    result=dialog.evaluate("""e=>{
      const s=getComputedStyle(e), b=getComputedStyle(e,'::backdrop');
      return [s.backgroundColor,s.backgroundImage.includes('radial-gradient'),
              (b.getPropertyValue('backdrop-filter')||b.getPropertyValue('-webkit-backdrop-filter')).includes('blur(13px)'),s.opacity]
    }""")
    assert result==['rgba(0, 0, 0, 0)',True,True,'1'],result


def visual_theme_dialogs(page):
    page.set_viewport_size({'width':320,'height':700})
    page.locator('#ts-back').click()
    week = page.locator('#schedule')
    sheet = week.evaluate("e=>[getComputedStyle(e).backgroundColor,getComputedStyle(e.querySelector('th.weekend')).backgroundColor]")
    for name in ['day','night']:
        page.locator('#data-menu').click()
        if name == 'night': page.locator('#lesnoy-theme-toggle').click()
        glass_dialog(page.locator('#editor-dialog'))
        assert page.locator('#close-dialog').evaluate("e=>getComputedStyle(e).borderColor") == 'rgba(0, 0, 0, 0)'
        page.locator('[data-month-action="private-shift-sync-control"]').click()
        sync = page.locator('#private-sync-dialog')
        glass_dialog(sync)
        assert sync.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        assert sync.locator('input[type=password][name=key]').count() == 1
        assert sync.locator('input[name=key]').evaluate("e=>document.activeElement!==e")
        assert sync.locator('.private-sync-form > .form-actions .button').count() == 2
        assert sync.locator('[data-viewer]').is_hidden(), 'Viewer setup stays hidden without a private connection'
        close = sync.locator('[data-sync-close]')
        form = sync.locator('.private-sync-form')
        before = close.bounding_box()
        sync.locator('[type=submit]').scroll_into_view_if_needed()
        assert form.evaluate('e=>e.scrollTop') > 0
        assert close.bounding_box() == before
        close.click()
        page.locator('#data-menu').click()
        page.locator('[data-month-action="private-shift-sync-control"]').click()
        assert form.evaluate('e=>e.scrollTop') == 0
        close.click()
        assert not sync.is_visible()
        assert week.evaluate("e=>[getComputedStyle(e).backgroundColor,getComputedStyle(e.querySelector('th.weekend')).backgroundColor]") == sheet
    page.locator('#ts-open').click()
    assert not page.locator('#ts-month-label').inner_text().endswith('г.')
    page.locator('#ts-green-mark').press('ArrowDown')
    glass_dialog(page.locator('#ts-dialog'))
    page.locator('#ts-mark-extra-report').click()
    glass_dialog(page.locator('#ts-dialog'))
    color = lambda selector: page.locator(selector).evaluate("e=>getComputedStyle(e).backgroundColor")
    assert color('.ts-extra-ng .ts-extra-totals span:first-child') != color('.ts-extra-group:not(.ts-extra-ng) .ts-extra-totals span:first-child')
    assert color('.ts-extra-ng .ts-extra-totals span+span') == color('.ts-extra-group:not(.ts-extra-ng) .ts-extra-totals span+span') == 'rgb(56, 56, 56)'
    page.locator('#ts-dialog-close').click()
    page.locator('#ts-dialog-close').click()


def run(browser,url):
    c=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True);page=c.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(url,wait_until='networkidle')
    # Simulate updating a browser with a user-designed old menu.
    page.evaluate('''key=>{localStorage.setItem(key,JSON.stringify({version:1,layouts:{'coarse-portrait-week':{height:380,footerHeight:100,items:{'id:next-week':{x:.9,y:110,w:40,h:35,scale:1}}}}}));localStorage.removeItem('lesnoy-kitchen:compact-menu:v1');}''',KEY)
    data=page.evaluate("JSON.stringify([localStorage.getItem(LesnoyCore.STORAGE_KEY),localStorage.getItem(LesnoyTimesheetCore.STORAGE_KEY)])")
    page.reload(wait_until='networkidle');saved=page.evaluate('LesnoyMenuLayout.getSettings()');assert not saved['layouts'];assert saved['previous']['layouts']['coarse-portrait-week']['height']==380
    assert page.evaluate("JSON.stringify([localStorage.getItem(LesnoyCore.STORAGE_KEY),localStorage.getItem(LesnoyTimesheetCore.STORAGE_KEY)])")==data
    for width in [320,360,375,390,590,761,1440]:
        page.set_viewport_size({'width':width,'height':1000 if width>650 else 844})
        for monthly in [False,True]:
            page.locator('#ts-open' if monthly else '#ts-back').click()
            if not monthly:
                for date in ['2026-11-23','2026-11-30','2026-12-28']:
                    page.locator('#week-date').fill(date);page.locator('#week-date').dispatch_event('change');geometry(page)
                page.locator('#next-week').click()
                assert page.locator('#week-date').input_value() == '2027-01-04'
                page.locator('#prev-week').click()
                assert page.locator('#week-date').input_value() == '2026-12-28'
            else:geometry(page)
            organized_rows(page,monthly)
            coordinates = shared_header_geometry(page, monthly)
            if not monthly:
                week_coordinates = coordinates
            else:
                assert all(abs(a-b)<1.1 for first, second in zip(week_coordinates, coordinates)
                           for a,b in zip(first,second)), (width, week_coordinates, coordinates)
            if width == 390: zoom_notice(page,monthly)
            page.mouse.move(0,0)
            glass_controls(page,monthly)
            visual_seams(page,monthly)
            consistent_spacing(page,monthly)
            if not monthly: week_grid(page)
            if monthly:
                for id in ['ts-png','ts-export','ts-backup','ts-restore','ts-csv','ts-brush-confirmed']:assert not page.locator('#'+id).is_visible()
            verify_data_menu(page,monthly)
    fast_interaction_checks(page)
    page.locator('#ts-palette [data-ts-brush="1"]').click()
    assert page.locator('#ts-palette [data-ts-brush="1"]').get_attribute('aria-pressed')=='true'
    page.reload(wait_until='networkidle')
    assert page.locator('#ts-panel').is_visible()
    assert page.locator('#ts-palette [aria-pressed="true"]').count()==0
    assert page.locator('#ts-palette :focus').count()==0
    page.set_viewport_size({'width':844,'height':390});page.wait_for_function("document.documentElement.classList.contains('landscape-sheet')")
    for monthly in [False,True]:
        if not page.locator('#mobile-menu').is_visible():page.locator('#mobile-menu-toggle').click()
        page.locator('#ts-open' if monthly else '#ts-back').click()
        page.locator('#mobile-menu-toggle').click();geometry(page);organized_rows(page,monthly,True)
        page.mouse.move(0,0)
        glass_controls(page,monthly)
        visual_seams(page,monthly,True)
        consistent_spacing(page,monthly,True)
        if not monthly: week_grid(page)
        verify_data_menu(page,monthly)
        assert page.locator('#ts-body' if monthly else '#table-scroll').bounding_box()['height']>380
        drawer=page.locator('#mobile-menu')
        margin=drawer.evaluate('''e => {
          e.style.setProperty('--drawer-system-right','62px');
          const transfer=e.querySelector(document.documentElement.classList.contains('monthly-active')?'#ts-import-week':'#sync-timesheet');
          return e.getBoundingClientRect().right-transfer.getBoundingClientRect().right;
        }''')
        assert 29<=margin<=32, margin
        geometry(page);organized_rows(page,monthly,True)
        drawer.evaluate("e => e.style.removeProperty('--drawer-system-right')")
    for width in [320,390]:virtual_landscape(page,width)
    visual_theme_dialogs(page)
    assert not errors,errors;c.close();return {'browser':browser.browser_type.name,'compact_menu':'passed at 320/390/590/1440 and landscape','old_layout':'archived; table data unchanged'}
if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--url',default='http://127.0.0.1:8765');args=parser.parse_args()
    with sync_playwright() as p:
        results=[]
        for engine in ['chromium','webkit']:
            b=getattr(p,engine).launch();results.append(run(b,args.url));b.close()
        print(json.dumps(results,ensure_ascii=False,indent=2))
