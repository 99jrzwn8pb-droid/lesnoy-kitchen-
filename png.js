/* PNG в виде компактного листа Excel. Экспорт рисуется непосредственно
   в Canvas и включает все строки независимо от прокрутки экрана. */
(function (root) {
  'use strict';

  const WIDTH = 1200;
  const EDGE = 1;
  const INNER = WIDTH - EDGE * 2;
  const TITLE_HEIGHT = 38;
  const DAY_HEIGHT = 26;
  const DATE_HEIGHT = 24;
  const C = { ink: '#000000', line: '#000000', paper: '#ffffff', weekend: '#ffff66' };
  const DAYS = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];

  function font(ctx, weight, size, italic = false) {
    ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px Arial, "Liberation Sans", sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillStyle = C.ink;
  }

  function wrap(ctx, value, maxWidth) {
    const output = [];
    String(value == null ? '' : value).split(/\r?\n/).forEach(paragraph => {
      let current = '';
      const words = paragraph.split(/\s+/).filter(Boolean);
      if (!words.length) { output.push(''); return; }
      words.forEach(word => {
        const candidate = current ? current + ' ' + word : word;
        if (ctx.measureText(candidate).width <= maxWidth) { current = candidate; return; }
        if (current) { output.push(current); current = ''; }
        if (ctx.measureText(word).width <= maxWidth) { current = word; return; }
        Array.from(word).forEach(char => {
          if (current && ctx.measureText(current + char).width > maxWidth) {
            output.push(current); current = '';
          }
          current += char;
        });
      });
      if (current) output.push(current);
    });
    return output.length ? output : [''];
  }

  function drawLines(ctx, content, x, y, width, height, lineHeight) {
    ctx.textAlign = 'center';
    const top = y + (height - content.length * lineHeight) / 2;
    content.forEach((line, index) => ctx.fillText(line, x + width / 2, top + index * lineHeight));
    ctx.textAlign = 'left';
  }

  function cell(ctx, x, y, width, height, fill = C.paper, lineWidth = 0.75) {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, width, height);
    ctx.strokeStyle = C.line;
    ctx.lineWidth = lineWidth;
    ctx.strokeRect(x, y, width, height);
    ctx.fillStyle = C.ink;
  }

  function vertical(ctx, x, top, bottom, thickness = 1.5) {
    ctx.strokeStyle = C.line;
    ctx.lineWidth = thickness;
    ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke();
  }

  function displayDate(key) {
    return new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC'
    }).format(new Date(key + 'T12:00:00Z'));
  }

  function datesFor(key) {
    if (root.LesnoyCore) return root.LesnoyCore.weekDates(key);
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(key + 'T12:00:00Z');
      date.setUTCDate(date.getUTCDate() + index);
      return date.toISOString().slice(0, 10);
    });
  }

  function splitShift(label) {
    const text = String(label || '').trim();
    const match = text.match(/^(\d{1,2})(?::(\d{2}))?\s*[-–—−]\s*(\d{1,2})(?::(\d{2}))?$/);
    if (match) {
      const first = match[1].padStart(2, '0') + ':' + (match[2] || '00');
      const second = match[3].padStart(2, '0') + ':' + (match[4] || '00');
      const valid = /^([01]\d|2[0-3]):[0-5]\d$/;
      if (valid.test(first) && valid.test(second)) return [first, second];
    }
    // В оригинальном листе обозначение «Р» занимает обе половины дня.
    return [text, text];
  }

  async function render(state, weekKey, { includePhones = true, printQuality = false } = {}) {
    if (!root.document) throw new Error('Экспорт PNG доступен в браузере.');
    const canvas = root.document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Браузер не поддерживает создание изображения.');
    const dates = datesFor(weekKey);
    const shifts = new Map(state.shifts.map(shift => [shift.id, shift]));
    const week = state.weeks[weekKey] || {};
    const departmentWeek = state.departmentWeeks?.[weekKey] || {};
    const nameWidth = includePhones ? 190 : 220;
    const phoneWidth = includePhones ? 120 : 0;
    const leftWidth = nameWidth + phoneWidth;
    const dayWidth = (INNER - leftWidth) / 7;
    const halfWidth = dayWidth / 2;
    const dayStart = EDGE + leftWidth;
    const headerY = EDGE + TITLE_HEIGHT;
    const bodyY = headerY + DAY_HEIGHT + DATE_HEIGHT;
    const rows = [];
    let y = bodyY;
    function shiftCells(values) {
      font(ctx, 400, 14, true);
      return dates.map((_, day) => {
        const shift = shifts.get((values || [])[day]);
        const parts = splitShift(shift ? shift.label : '');
        return parts.map(part => wrap(ctx, part, halfWidth - 8));
      });
    }

    // Каждая подпись измеряется в пределах своей ячейки, длинные слова переносятся.
    state.departments.forEach(department => {
      const employees = state.employees.filter(person => person.department === department.id);
      const departmentValues = departmentWeek[department.id] || [];
      if (!employees.length && state.employees.length && !departmentValues.some(value => shifts.has(value))) return;
      font(ctx, 700, 16, true);
      const groupLines = wrap(ctx, department.name, leftWidth - 12);
      const groupCells = shiftCells(departmentValues);
      const groupCellLines = Math.max(...groupCells.flat().map(lines => lines.length));
      const groupHeight = Math.max(26, groupLines.length * 19 + 7, groupCellLines * 17 + 9);
      rows.push({ type: 'department', text: groupLines, cells: groupCells, y, height: groupHeight });
      y += groupHeight;
      employees.forEach(person => {
        font(ctx, 400, 15, true);
        const nameLines = wrap(ctx, person.name, nameWidth - 10);
        font(ctx, 400, 13, true);
        const phoneLines = includePhones ? wrap(ctx, person.phone || '', phoneWidth - 6) : [];
        const cells = shiftCells(week[person.id]);
        const lineCount = Math.max(nameLines.length, phoneLines.length, ...cells.flat().map(lines => lines.length));
        const height = Math.max(28, lineCount * 18 + 10);
        rows.push({ type: 'person', nameLines, phoneLines, cells, y, height });
        y += height;
      });
    });
    if (!state.employees.length) {
      rows.push({ type: 'empty', y, height: 48 });
      y += 48;
    }
    const height = Math.ceil(y + EDGE);
    // Ограничиваем площадь и длину Canvas для мобильных браузеров.
    const scale = Math.min(printQuality ? 4 : 2, Math.sqrt(15000000 / (WIDTH * height)), 16000 / height);
    canvas.width = Math.floor(WIDTH * scale);
    canvas.height = Math.floor(height * scale);
    ctx.scale(canvas.width / WIDTH, canvas.height / height);
    ctx.fillStyle = C.paper;
    ctx.fillRect(0, 0, WIDTH, height);

    // Объединённая строка заголовка и двухстрочная шапка, как в исходном Excel.
    cell(ctx, EDGE, EDGE, INNER, TITLE_HEIGHT, C.paper, 1.5);
    font(ctx, 700, 26, true);
    drawLines(ctx, ['График кухни "ЛЕСНОЙ"'], EDGE, EDGE, INNER, TITLE_HEIGHT, 30);
    cell(ctx, EDGE, headerY, nameWidth, DAY_HEIGHT + DATE_HEIGHT, C.paper, 1.5);
    font(ctx, 400, 15);
    drawLines(ctx, wrap(ctx, 'Фамилия Имя сотрудника', nameWidth - 12), EDGE, headerY, nameWidth, DAY_HEIGHT + DATE_HEIGHT, 18);
    if (includePhones) {
      cell(ctx, EDGE + nameWidth, headerY, phoneWidth, DAY_HEIGHT + DATE_HEIGHT, C.paper, 1.5);
      drawLines(ctx, ['№ телефона'], EDGE + nameWidth, headerY, phoneWidth, DAY_HEIGHT + DATE_HEIGHT, 18);
    }
    dates.forEach((date, day) => {
      const x = dayStart + day * dayWidth;
      const fill = day === 4 || day === 5 ? C.weekend : C.paper;
      cell(ctx, x, headerY, dayWidth, DAY_HEIGHT, fill, 1.5);
      font(ctx, 700, 16, true);
      drawLines(ctx, [DAYS[day]], x, headerY, dayWidth, DAY_HEIGHT, 19);
      cell(ctx, x, headerY + DAY_HEIGHT, dayWidth, DATE_HEIGHT, fill, 1.5);
      font(ctx, 700, 15);
      drawLines(ctx, [displayDate(date)], x, headerY + DAY_HEIGHT, dayWidth, DATE_HEIGHT, 18);
    });

    rows.forEach(row => {
      if (row.type === 'empty') {
        cell(ctx, EDGE, row.y, INNER, row.height, C.paper, 1.5);
        font(ctx, 400, 15, true);
        drawLines(ctx, ['Добавьте сотрудников и заполните график'], EDGE, row.y, INNER, row.height, 18);
        return;
      }
      if (row.type === 'department') {
        cell(ctx, EDGE, row.y, leftWidth, row.height, C.paper, 1.5);
        font(ctx, 700, 16, true);
        drawLines(ctx, row.text, EDGE, row.y, leftWidth, row.height, 19);
      } else {
        cell(ctx, EDGE, row.y, nameWidth, row.height, C.paper, 1.5);
        font(ctx, 400, 15, true);
        drawLines(ctx, row.nameLines, EDGE, row.y, nameWidth, row.height, 18);
        if (includePhones) {
          cell(ctx, EDGE + nameWidth, row.y, phoneWidth, row.height, C.paper, 1.5);
          font(ctx, 400, 13, true);
          drawLines(ctx, row.phoneLines, EDGE + nameWidth, row.y, phoneWidth, row.height, 17);
        }
      }
      dates.forEach((_, day) => {
        const x = dayStart + day * dayWidth;
        const fill = day === 4 || day === 5 ? C.weekend : C.paper;
        for (let half = 0; half < 2; half++) {
          cell(ctx, x + half * halfWidth, row.y, halfWidth, row.height, fill);
          if (row.cells) {
            font(ctx, 400, 14, true);
            drawLines(ctx, row.cells[day][half], x + half * halfWidth, row.y, halfWidth, row.height, 17);
          }
        }
        vertical(ctx, x, row.y, row.y + row.height);
      });
      vertical(ctx, WIDTH - EDGE, row.y, row.y + row.height);
    });
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(EDGE, EDGE, INNER, height - EDGE * 2);

    let blob = await new Promise((resolve, reject) => {
      canvas.toBlob(result => result ? resolve(result) : reject(new Error('Не удалось создать PNG. Попробуйте закрыть лишние вкладки и повторить.')), 'image/png');
    });
    if (printQuality) blob = await withDpi(blob,400);
    const result = { blob, filename: `lesnoy-grafik-${weekKey}${printQuality ? "-a4" : ""}.png`, width: canvas.width, height: canvas.height };
    canvas.width = 1; canvas.height = 1;
    return result;
  }

  // Mobile-first weekly PNG. It reads no phone or payroll fields.
  async function renderChat(state, weekKey) {
    const canvas = root.document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Браузер не поддерживает создание изображения.');
    const w = 760, pad = 12, nameW = 176, dayW = (w - pad * 2 - nameW) / 7;
    const dates = datesFor(weekKey);
    const shifts = new Map(state.shifts.map(({id, label}) => [id, label]));
    const rows = [];
    let overnight = false, y = 154;
    function addRow(name, values, department, zebra) {
      font(ctx, 700, 21);
      const names = wrap(ctx, name, nameW - 20);
      font(ctx, 700, 20);
      const cells = dates.map((_, day) => {
        const label = String(shifts.get(values?.[day]) || '').trim();
        if (!label) return { lines: [] };
        const [start, end] = splitShift(label);
        if (start !== label && end !== label) {
          const next = end < start;
          overnight ||= next;
          return { lines: [start, end + (next ? '*' : '')], timed: true };
        }
        return { lines: wrap(ctx, label, dayW - 10) };
      });
      const height = Math.max(department ? 37 : 56, Math.max(names.length, ...cells.map(c => c.lines.length)) * 23 + 12);
      rows.push({names, cells, department, zebra, y, height});
      y += height;
    }
    const week = state.weeks[weekKey] || {};
    const deptWeek = state.departmentWeeks?.[weekKey] || {};
    state.departments.forEach(dept => {
      const people = state.employees.filter(person => person.department === dept.id);
      if (!people.length && !deptWeek[dept.id]?.some(id => shifts.has(id))) return;
      addRow(dept.name, deptWeek[dept.id], true, false);
      people.forEach((person, i) => addRow(person.name, week[person.id], false, i % 2 === 1));
    });
    if (!rows.length) y += 58;
    const height = y + (overnight ? 52 : 18);
    const scale = Math.min(2, Math.sqrt(15_000_000 / (w * height)), 16000 / height);
    canvas.width = Math.floor(w * scale);
    canvas.height = Math.floor(height * scale);
    ctx.scale(canvas.width / w, canvas.height / height);

    const fill = (color, x, top, width, rowHeight) => {
      ctx.fillStyle = color; ctx.fillRect(x, top, width, rowHeight);
    };
    const ink = '#182e26', green = '#23503d', muted = '#4d6257', edge = '#d7e1d8';
    const shortDays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
    const isBusy = day => day === 4 || day === 5;
    const dateShort = day => displayDate(day).slice(0, 5);
    function write(value, weight, size, color, x, top) {
      font(ctx, weight, size);
      ctx.fillStyle = color;
      ctx.fillText(value, x, top);
    }
    fill('#ffffff', 0, 0, w, height);
    fill('#183d30', 0, 0, w, 92);
    write('ЛЕСНОЙ · График кухни', 700, 30, '#ffffff', 22, 14);
    write(displayDate(dates[0]) + ' – ' + displayDate(dates[6]), 700, 21, '#d6e8df', 22, 55);
    fill('#edf3ee', pad, 92, nameW, 62);
    write('Сотрудник', 700, 21, green, pad + 10, 113);
    dates.forEach((date, day) => {
      const x = pad + nameW + dayW * day;
      fill(isBusy(day) ? '#f5e5ad' : '#edf3ee', x, 92, dayW, 62);
      font(ctx, 700, 21);
      ctx.fillStyle = ink;
      drawLines(ctx, [shortDays[day], dateShort(date)], x, 92, dayW, 62, 24);
    });
    for (const row of rows) {
      const base = row.department ? '#e5efe7' : row.zebra ? '#f6f9f6' : '#ffffff';
      fill(base, pad, row.y, w - pad * 2, row.height);
      const nameY = row.y + (row.height - row.names.length * 23) / 2;
      row.names.forEach((name, i) => write(name, 700, 21, row.department ? green : ink, pad + 10, nameY + i * 23));
      row.cells.forEach(({lines, timed}, day) => {
        const x = pad + nameW + day * dayW;
        if (isBusy(day)) fill(lines.length ? '#fbefd0' : '#fcf7e9', x, row.y, dayW, row.height);
        else if (lines.length && !row.department) fill('#eef6ef', x, row.y, dayW, row.height);
        fill(edge, x, row.y, 1, row.height);
        const firstY = row.y + (row.height - lines.length * 23) / 2;
        ctx.textAlign = 'center';
        lines.forEach((line, i) => write(line, timed && i ? 500 : 700, 20, timed && i ? muted : ink, x + dayW / 2, firstY + 23 * i));
        ctx.textAlign = 'left';
      });
      fill(edge, pad, row.y + row.height - 1, w - pad * 2, 1);
    }
    if (!rows.length) write('В графике пока нет сотрудников', 600, 21, muted, pad + 10, 172);
    if (overnight) write('* Окончание смены на следующий день', 600, 18, muted, pad + 10, y + 15);

    try {
      const blob = await new Promise((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error('Не удалось создать PNG.')), 'image/png'));
      return { blob, filename: `lesnoy-grafik-${weekKey}-chat.png`, width: canvas.width, height: canvas.height };
    } finally { canvas.width = 1; canvas.height = 1; }
  }

  // pHYs задаёт физическое разрешение файла, не пересжимая пиксели.
  async function withDpi(blob, dpi) {
    if (!Number.isInteger(dpi) || dpi < 72 || dpi > 1200) throw new Error('Неверное разрешение PNG.');
    const buffer = blob.arrayBuffer ? await blob.arrayBuffer() : await new Promise((resolve,reject) => {
      const reader = new root.FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('Не удалось подготовить PNG для печати.')); reader.readAsArrayBuffer(blob);
    });
    const bytes = new Uint8Array(buffer), view = new DataView(buffer);
    if (bytes.length < 33 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a) throw new Error('Повреждён PNG.');
    const physical = new Uint8Array(21), pv = new DataView(physical.buffer);
    pv.setUint32(0,9); physical.set([112,72,89,115],4);
    const ppm = Math.round(dpi / 0.0254); pv.setUint32(8,ppm); pv.setUint32(12,ppm); physical[16] = 1;
    let crc = 0xffffffff;
    for (let i=4;i<17;i++) { crc ^= physical[i]; for (let bit=0;bit<8;bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
    pv.setUint32(17,(crc ^ 0xffffffff) >>> 0);
    const chunks = [bytes.subarray(0,8)]; let inserted = false;
    for (let at=8;at+12<=bytes.length;) {
      const size=view.getUint32(at),end=at+size+12;
      if(end>bytes.length)throw new Error('Повреждён PNG.');
      const type=view.getUint32(at+4);
      if(type!==0x70485973)chunks.push(bytes.subarray(at,end));
      if(type===0x49484452){chunks.push(physical);inserted=true;}
      at=end;
    }
    if(!inserted)throw new Error('Повреждён PNG.');
    return new Blob(chunks,{type:'image/png'});
  }
  root.LesnoyPNG = { render, renderChat, withDpi };
  if (typeof module !== 'undefined' && module.exports) module.exports = { render, renderChat, withDpi };
})(typeof window !== 'undefined' ? window : globalThis);
