/* Minimal vector PDF for the weekly schedule. All roster data stays in this tab. */
(() => {
  'use strict';
  const base = document.currentScript.src;
  const encoder = new TextEncoder();
  const encode = s => encoder.encode(s);
  const hex = n => n.toString(16).padStart(4,'0');
  const num = n => String(Math.round(n * 1000) / 1000);
  const PT = 72 / 25.4, W = 297 * PT, H = 210 * PT, M = 10 * PT;
  const FULL = W - M * 2, NAME = 144, PHONE = 88, DAY = (FULL - NAME - PHONE) / 7;
  const fontName = '/LesnoySans';
  let assets;
  function loadFont() {
    const get = async (path, method) => {
      const response = await fetch(new URL(path,base));
      if (!response.ok) throw new Error('font unavailable');
      return response[method]();
    };
    return assets ||= Promise.all([
      get('vendor/lesnoy-sans.json?v=1','json'),
      get('vendor/lesnoy-sans.ttf?v=1','arrayBuffer')
    ]).catch(error => { assets = null; throw error; });
  }

  async function create(snapshot) {
    const [metrics, fontBuffer] = await loadFont();
    const chars = new Map(), pages = [];
    let ops, y;
    const run = text => Array.from(text.normalize('NFC'), ch => {
      if (!metrics.glyphs[ch]) ch = '?';
      if (!chars.has(ch)) {
        const [gid,width] = metrics.glyphs[ch];
        chars.set(ch, {ch,gid,width,cid:chars.size + 1});
      }
      return chars.get(ch);
    });
    const text = (value,x,bottom,w,h,opts={}) => {
      if (!value) return;
      const glyphs = run(value);
      const natural = glyphs.reduce((sum,g) => sum + g.width,0) / 1000;
      const size = opts.size || 9;
      const scale = Math.min(1,(w-5)/(Math.max(1,natural)*size));
      const x0 = opts.left ? x+4 : x + (w - natural * size * scale)/2;
      const y0 = bottom + (h - size * 0.52)/2;
      ops.push(`q 0.08 g 0.08 G 0.19 w BT /F1 ${size} Tf ${num(scale*100)} Tz ${opts.bold?2:0} Tr 1 0 0 1 ${num(x0)} ${num(y0)} Tm <${glyphs.map(g=>hex(g.cid)).join('')}> Tj ET Q`);
    };
    function cell(x,bottom,w,h,label,opts={}) {
      const rect = [x,bottom,w,h].map(num).join(' ');
      if (opts.fill) ops.push(`q ${opts.fill} rg ${rect} re f Q`);
      ops.push(`0.24 G 0.38 w ${rect} re S`);
      text(label,x,bottom,w,h,opts);
    }
    const weekend = i => [4,5].includes(i) ? '1 0.966 0.79' : '';
    function newPage() {
      ops = []; pages.push(ops); y = H - M;
      cell(M,y-=26,FULL,26,snapshot.title,{size:15,bold:true});
      const header = y-32;
      cell(M,header,NAME,32,snapshot.nameLabel,{bold:true});
      cell(M+NAME,header,PHONE,32,snapshot.phoneLabel,{bold:true});
      snapshot.days.forEach((value,i) => {
        const x = M+NAME+PHONE+DAY*i, fill = weekend(i);
        cell(x,header+16,DAY,16,value,{size:8.5,bold:true,fill});
        cell(x,header,DAY,16,snapshot.dates[i],{size:8.5,bold:true,fill});
      });
      y = header;
    }
    function rowCell(row) {
      const h = row.department ? 19 : 17;
      y -= h;
      if (row.department) {
        cell(M,y,NAME+PHONE,h,row.name,{left:true,bold:true,fill:'0.94 0.94 0.94'});
      } else {
        cell(M,y,NAME,h,row.name,{left:true});
        cell(M+NAME,y,PHONE,h,row.phone,{size:8});
      }
      row.shifts.forEach((pair,i) => {
        const x = M+NAME+PHONE+DAY*i, fill = weekend(i);
        if (pair[0] === pair[1] && pair[0]) {
          cell(x,y,DAY,h,pair[0],{fill});
        } else {
          cell(x,y,DAY/2,h,pair[0],{fill});
          cell(x+DAY/2,y,DAY/2,h,pair[1],{fill});
        }
      });
    }
    newPage();
    snapshot.rows.forEach((row,i) => {
      const keepNext = row.department && snapshot.rows[i+1] && !snapshot.rows[i+1].department;
      if (y - (row.department ? 19 : 17) - (keepNext ? 17 : 0) < M) newPage();
      rowCell(row);
    });
    return pack(metrics, new Uint8Array(fontBuffer), [...chars.values()], pages);
  }

  function pack(metrics, font, glyphs, pages) {
    const parts = [], offsets = [0];
    let length = 0;
    const add = value => {
      const bytes = typeof value === 'string' ? encode(value) : value;
      parts.push(bytes); length += bytes.length;
    };
    const obj = (id, value) => {
      offsets[id] = length;
      add(`${id} 0 obj\n${value}\nendobj\n`);
    };
    const stream = (id, dict, bytes) => {
      offsets[id] = length;
      add(`${id} 0 obj\n<< /Length ${bytes.length} ${dict} >>\nstream\n`);
      add(bytes); add('\nendstream\nendobj\n');
    };
    add('%PDF-1.4\n');
    add(new Uint8Array([37,226,227,207,211,10]));
    obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
    obj(2,`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_,i)=>8+i*2+' 0 R').join(' ')}] >>`);
    obj(3,`<< /Type /Font /Subtype /Type0 /BaseFont ${fontName} /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode 6 0 R >>`);
    obj(4,`<< /Type /Font /Subtype /CIDFontType2 /BaseFont ${fontName} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 5 0 R /DW 500 /W [1 [${glyphs.map(g=>g.width).join(' ')}]] /CIDToGIDMap 7 0 R >>`);
    const fontId = 8+pages.length*2;
    obj(5,`<< /Type /FontDescriptor /FontName ${fontName} /Flags 32 /FontBBox [${metrics.bbox.join(' ')}] /ItalicAngle 0 /Ascent ${metrics.ascent} /Descent ${metrics.descent} /CapHeight ${metrics.capHeight} /StemV 80 /FontFile2 ${fontId} 0 R >>`);
    const map = ['/CIDInit /ProcSet findresource begin','12 dict begin','begincmap','/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def','/CMapName /LesnoyUnicode def','/CMapType 2 def','1 begincodespacerange','<0000> <FFFF>','endcodespacerange'];
    const gids = new Uint8Array((glyphs.length+1)*2);
    glyphs.forEach(({cid,gid}) => { gids[cid*2]=gid>>8; gids[cid*2+1]=gid&255; });
    for (let i=0;i<glyphs.length;i+=100) {
      const sub=glyphs.slice(i,i+100);
      map.push(sub.length+' beginbfchar',...sub.map(g=>`<${hex(g.cid)}> <${hex(g.ch.charCodeAt(0))}>`),'endbfchar');
    }
    map.push('endcmap','CMapName currentdict /CMap defineresource pop','end','end');
    stream(6,'',encode(map.join('\n')));
    stream(7,'',gids);
    pages.forEach((ops,i) => {
      const id=8+i*2;
      obj(id,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(W)} ${num(H)}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${id+1} 0 R >>`);
      stream(id+1,'',encode(ops.join('\n')));
    });
    stream(fontId,`/Length1 ${font.length}`,font);
    const xref=length;
    add(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
    offsets.slice(1).forEach(n=>add(String(n).padStart(10,'0')+' 00000 n \n'));
    add(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts,{type:'application/pdf'});
  }
  window.LesnoySchedulePDF = Object.freeze({create});
})();
