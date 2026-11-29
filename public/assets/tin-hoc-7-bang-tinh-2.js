const find = id => document.getElementById(id);
const sheet = find('sheet');
const viewport = find('viewport');
const address = find('address');
const input = find('value');
const preview = find('preview');
const ribbon = find('ribbon');
const fileView = find('file-view');
const fileTab = find('file-tab');
const heading = 'SỔ THEO DÕI SÁCH';
const initialRows = [
  [], ['Tên sách', 'Số lượng', 'Ghi chú', 'Tạm'],
  ['Dế Mèn phiêu lưu ký', '12', 'Đã kiểm', 'Nháp'],
  ['Đất rừng phương Nam', '8', 'Chờ kiểm', 'Nháp'],
  ['Dòng nháp', '2', '', 'Xóa dòng này'], [], [], [],
];
const initialWidths = [164, 106, 118, 104, 86, 86];
const initialHeight = 32;
let rows, widths, heights, merged, anchor, end, selectionMode, clipboard, step, drag, resize;

const tasks = [
  ['Gộp ô làm tiêu đề', 'Chọn A1:D1. Trong Home → Alignment, mở Merge & Center rồi chọn Merge & Center (Gộp ô).', 'merge', zone => isZone(zone, 0, 0, 0, 3)],
  ['Gõ tiêu đề', `Chọn A1, nhập “${heading}” vào ô bên cạnh fx rồi nhấn Enter.`, 'edit', cell => cell.row === 0 && cell.col === 0 && rows[0][0].trim().toLocaleUpperCase('vi') === heading && isZone(merged, 0, 0, 0, 3)],
  ['Chèn cột', 'Chọn cột B rồi vào Home → Cells → Insert → Insert Sheet Columns. Cột mới nằm bên trái cột B cũ.', 'insert-col', index => index === 1],
  ['Chèn hàng', 'Chọn hàng 4 rồi vào Home → Cells → Insert → Insert Sheet Rows. Hàng mới nằm phía trên hàng 4 cũ.', 'insert-row', index => index === 3],
  ['Xóa cột', 'Chọn cột E (có tiêu đề Tạm) rồi vào Home → Cells → Delete → Delete Sheet Columns.', 'delete-col', ({ index, deleted }) => index === 4 && deleted[1] === 'Tạm'],
  ['Xóa hàng', 'Chọn hàng 6 (Dòng nháp) rồi vào Home → Cells → Delete → Delete Sheet Rows.', 'delete-row', ({ index, deleted }) => index === 5 && deleted[0] === 'Dòng nháp'],
  ['Sao chép dữ liệu', 'Chọn C3:D3 rồi bấm Copy trong nhóm Clipboard hoặc nhấn Ctrl+C.', 'copy', zone => isZone(zone, 2, 2, 2, 3)],
  ['Dán dữ liệu', 'Chọn C4 rồi bấm Paste trong nhóm Clipboard hoặc nhấn Ctrl+V. Dữ liệu được dán vào C4:D4.', 'paste', zone => isZone(zone, 3, 2, 3, 3) && isZone(clipboard.source, 2, 2, 2, 3)],
  ['Xóa nội dung ô', 'Chọn D4 rồi vào Home → Editing → Clear → Clear Contents, hoặc nhấn phím Delete. Hàng 4 vẫn được giữ lại.', 'clear', zone => isZone(zone, 3, 3, 3, 3) && rows[3][2] === '12'],
  ['Kéo rộng cột', 'Kéo mép phải của tiêu đề cột A sang phải ít nhất 26 px (đạt 190 px).', 'col-size', index => index === 0 && widths[0] >= 190],
  ['Kéo cao hàng', 'Kéo mép dưới của tiêu đề hàng 1 xuống ít nhất 16 px (đạt 48 px). Có thể dùng phím mũi tên khi đặt tiêu điểm vào mép.', 'row-size', index => index === 0 && heights[0] >= 48],
  ['Lưu tệp', 'Chọn File → Save hoặc bấm biểu tượng đĩa mềm để tải tệp Excel XML (.xml).', 'save'],
  ['Xem trước khi in', 'Chọn File → Print để xem trước. Bấm In bảng tính nếu muốn gửi tới máy in hoặc lưu PDF.', 'print'],
];

const colName = index => String.fromCharCode(65 + index);
const cellName = ({ row, col }) => `${colName(col)}${row + 1}`;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const contains = (zone, row, col) => zone && row >= zone.top && row <= zone.bottom && col >= zone.left && col <= zone.right;
const isZone = (zone, top, left, bottom, right) => zone && zone.top === top && zone.left === left && zone.bottom === bottom && zone.right === right;
const isCovered = (row, col) => contains(merged, row, col) && col !== merged.left;
const active = () => isCovered(anchor.row, anchor.col) ? { row: anchor.row, col: merged.left } : anchor;
const say = message => { find('status').textContent = message; };

function selected() {
  const zone = { top: Math.min(anchor.row, end.row), bottom: Math.max(anchor.row, end.row), left: Math.min(anchor.col, end.col), right: Math.max(anchor.col, end.col) };
  if (merged && zone.top <= merged.top && zone.bottom >= merged.top && zone.left <= merged.right && zone.right >= merged.left) {
    zone.left = Math.min(zone.left, merged.left);
    zone.right = Math.max(zone.right, merged.right);
  }
  return zone;
}

function setSelection(first, last = first, mode = 'cells') {
  anchor = first;
  end = last;
  selectionMode = mode;
  paintSelection();
}

function zoneName(zone) {
  const start = cellName({ row: zone.top, col: zone.left });
  const stop = cellName({ row: zone.bottom, col: zone.right });
  return start === stop ? start : `${start}:${stop}`;
}

function paintSelection() {
  const zone = selected();
  const current = active();
  address.value = zoneName(zone);
  input.value = rows[current.row][current.col];
  sheet.querySelectorAll('td').forEach(cell => {
    const { row, col } = point(cell);
    cell.classList.toggle('selected', contains(zone, row, col));
    cell.classList.toggle('active', row === current.row && col === current.col);
  });
  sheet.querySelectorAll('th[data-axis]').forEach(header => {
    const index = Number(header.dataset.index);
    const column = header.dataset.axis === 'col';
    header.classList.toggle('highlight', column ? index >= zone.left && index <= zone.right : index >= zone.top && index <= zone.bottom);
  });
}

function make(tag, text = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

function header(axis, index) {
  const column = axis === 'col';
  const name = `${column ? 'cột' : 'hàng'} ${column ? colName(index) : index + 1}`;
  const element = make('th');
  element.scope = column ? 'col' : 'row';
  element.dataset.axis = axis;
  element.dataset.index = index;
  const button = make('button', column ? colName(index) : index + 1);
  button.type = 'button';
  button.setAttribute('aria-label', `Chọn ${name}`);
  const handle = make('span');
  handle.className = `resize ${axis}-resize`;
  handle.tabIndex = 0;
  handle.setAttribute('role', 'separator');
  handle.setAttribute('aria-orientation', column ? 'vertical' : 'horizontal');
  handle.setAttribute('aria-label', `Đổi kích thước ${name}`);
  element.append(button, handle);
  return element;
}

function fillRow(element, row, count, interactive) {
  for (let col = 0; col < count; col += 1) {
    if (isCovered(row, col)) continue;
    const cell = make('td', rows[row][col]);
    if (contains(merged, row, col)) {
      cell.colSpan = merged.right - merged.left + 1;
      cell.className = 'merged';
    }
    if (interactive) {
      cell.dataset.row = row;
      cell.dataset.col = col;
    }
    element.append(cell);
  }
}

function renderSheet() {
  const columns = make('colgroup');
  const cornerCol = make('col');
  cornerCol.style.width = '44px';
  columns.append(cornerCol, ...widths.map(() => make('col')));
  const top = make('thead');
  const topRow = make('tr');
  const corner = make('th');
  corner.className = 'corner';
  topRow.append(corner, ...widths.map((_, index) => header('col', index)));
  top.append(topRow);
  const body = make('tbody');
  rows.forEach((_, row) => {
    const line = make('tr');
    line.append(header('row', row));
    fillRow(line, row, widths.length, true);
    body.append(line);
  });
  sheet.replaceChildren(columns, top, body);
  paintDimensions();
  paintSelection();
}

function paintDimensions() {
  sheet.style.width = `${widths.reduce((total, width) => total + width, 44)}px`;
  widths.forEach((width, index) => { sheet.querySelector('colgroup').children[index + 1].style.width = `${width}px`; });
  heights.forEach((height, index) => { sheet.tBodies[0].rows[index].style.height = `${height}px`; });
  sheet.querySelectorAll('.resize').forEach(handle => {
    const { axis, index } = handle.parentElement.dataset;
    handle.setAttribute('aria-valuemin', axis === 'col' ? 62 : 30);
    handle.setAttribute('aria-valuemax', axis === 'col' ? 340 : 110);
    handle.setAttribute('aria-valuenow', (axis === 'col' ? widths : heights)[index]);
  });
}

function showProgress() {
  find('progress').max = tasks.length;
  find('progress').value = step;
  find('count').textContent = `${step}/${tasks.length} bước`;
  find('step-title').textContent = tasks[step] ? `${step + 1}. ${tasks[step][0]}` : 'Hoàn thành bài thực hành!';
  find('step-hint').textContent = tasks[step]?.[1] ?? 'Em đã thử đủ các thao tác. Có thể tiếp tục chỉnh bảng, lưu lại hoặc làm lại từ đầu.';
  find('steps').replaceChildren(...tasks.map(([title], index) => {
    const item = make('li', `${index < step ? 'Đã xong: ' : ''}${title}`);
    if (index < step) item.className = 'done';
    if (index === step) item.setAttribute('aria-current', 'step');
    return item;
  }));
}

function record(action, detail) {
  const task = tasks[step];
  if (task?.[2] === action && (!task[3] || task[3](detail))) {
    step += 1;
    showProgress();
  }
}

function reset() {
  setFileView(false);
  closeRibbonMenus();
  widths = [...initialWidths];
  rows = initialRows.map(row => Array.from({ length: widths.length }, (_, col) => row[col] ?? ''));
  heights = rows.map(() => initialHeight);
  merged = clipboard = drag = resize = null;
  anchor = end = { row: 0, col: 0 };
  selectionMode = 'cells';
  step = 0;
  renderSheet();
  showProgress();
  viewport.scrollTo(0, 0);
  say('Sẵn sàng. Chọn một ô hoặc nhập địa chỉ vùng để bắt đầu.');
}

function edit() {
  const cell = active();
  rows[cell.row][cell.col] = input.value;
  renderSheet();
  say(`Đã nhập nội dung vào ${cellName(cell)}.`);
  record('edit', cell);
  viewport.focus();
}

function selectAddress() {
  const value = address.value.trim().toUpperCase();
  const match = /^([A-Z])(\d+)(?::([A-Z])(\d+))?$/.exec(value);
  if (!match) return say('Nhập địa chỉ như A1 hoặc A1:D1.');
  const first = { row: Number(match[2]) - 1, col: match[1].charCodeAt(0) - 65 };
  const last = match[3] ? { row: Number(match[4]) - 1, col: match[3].charCodeAt(0) - 65 } : first;
  if ([first, last].some(({ row, col }) => row < 0 || row >= rows.length || col >= widths.length)) return say('Địa chỉ nằm ngoài trang tính.');
  setSelection(first, last);
  revealCell(active());
  viewport.focus({ preventScroll: true });
}

function revealCell(cell) {
  const col = isCovered(cell.row, cell.col) ? merged.left : cell.col;
  sheet.querySelector(`td[data-row="${cell.row}"][data-col="${col}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function forZone(zone, callback) {
  for (let row = zone.top; row <= zone.bottom; row += 1) {
    for (let col = zone.left; col <= zone.right; col += 1) callback(row, col);
  }
}

function mergeCells(zone) {
  if (zone.top !== zone.bottom || zone.left === zone.right) return say('Hãy chọn ít nhất hai ô liền nhau trên cùng một hàng.');
  if (merged) return say('Bảng thực hành chỉ có một vùng gộp. Bấm Bỏ gộp trước khi chọn vùng khác.');
  if (rows[zone.top].slice(zone.left + 1, zone.right + 1).some(Boolean)) return say('Hãy xóa nội dung ở các ô bên phải trước khi gộp để không mất dữ liệu.');
  merged = zone;
  anchor = end = { row: zone.top, col: zone.left };
  renderSheet();
  say('Đã gộp và căn giữa vùng đã chọn.');
  record('merge', zone);
}

function pasteCells() {
  if (!clipboard) return say('Hãy sao chép một ô hoặc vùng trước khi dán.');
  const { row, col } = active();
  const zone = { top: row, left: col, bottom: row + clipboard.values.length - 1, right: col + clipboard.values[0].length - 1 };
  if (zone.bottom >= rows.length || zone.right >= widths.length) return say('Vùng dán vượt ra ngoài trang tính.');
  let blocked = false;
  forZone(zone, (targetRow, targetCol) => { blocked ||= isCovered(targetRow, targetCol); });
  if (blocked) return say('Vùng dán đè lên ô gộp. Hãy chọn vị trí khác.');
  forZone(zone, (targetRow, targetCol) => { rows[targetRow][targetCol] = clipboard.values[targetRow - row][targetCol - col]; });
  end = { row: zone.bottom, col: zone.right };
  anchor = { row, col };
  selectionMode = 'cells';
  renderSheet();
  say(`Đã dán từ ${cellName(anchor)}.`);
  record('paste', zone);
}

function changeStructure(action) {
  const column = action.endsWith('col');
  const insert = action.startsWith('insert');
  const axis = column ? 'col' : 'row';
  if (selectionMode !== axis) return say(`Bấm ${column ? 'chữ ở đầu cột' : 'số ở đầu hàng'} trước khi ${insert ? 'chèn' : 'xóa'}.`);
  const sizes = column ? widths : heights;
  const index = anchor[axis];
  if (insert && sizes.length >= (column ? 26 : 30)) return say('Đã đạt giới hạn kích thước của bảng thực hành.');
  if (!insert && sizes.length === 1) return say('Trang tính phải còn ít nhất một hàng và một cột.');
  const name = column ? colName(index) : index + 1;
  let deleted;
  if (column) {
    if (insert) {
      widths.splice(index, 0, 100);
      rows.forEach(row => row.splice(index, 0, ''));
      if (merged && index <= merged.right) {
        merged.right += 1;
        if (index <= merged.left) merged.left += 1;
      }
    } else {
      widths.splice(index, 1);
      deleted = rows.map(row => row.splice(index, 1)[0]);
      if (merged && index <= merged.right) {
        merged.right -= 1;
        if (index < merged.left) merged.left -= 1;
        else if (index === merged.left) rows[merged.top][merged.left] = deleted[merged.top];
        if (merged.right === merged.left) merged = null;
      }
    }
  } else if (insert) {
    heights.splice(index, 0, initialHeight);
    rows.splice(index, 0, Array(widths.length).fill(''));
    if (merged && index <= merged.top) { merged.top += 1; merged.bottom += 1; }
  } else {
    heights.splice(index, 1);
    [deleted] = rows.splice(index, 1);
    if (merged?.top === index) merged = null;
    else if (merged && index < merged.top) { merged.top -= 1; merged.bottom -= 1; }
  }
  anchor = end = { row: column ? 0 : Math.min(index, rows.length - 1), col: column ? Math.min(index, widths.length - 1) : 0 };
  selectionMode = 'cells';
  renderSheet();
  say(`${insert ? 'Đã chèn' : 'Đã xóa'} ${column ? 'cột' : 'hàng'} ${name}.`);
  record(action, insert ? index : { index, deleted });
}

function usedRange() {
  let lastRow = merged?.bottom ?? 0;
  let lastCol = merged?.right ?? 0;
  rows.forEach((row, rowIndex) => row.forEach((value, col) => {
    if (value !== '') {
      lastRow = Math.max(lastRow, rowIndex);
      lastCol = Math.max(lastCol, col);
    }
  }));
  return { lastRow, lastCol };
}

function saveSheet() {
  const escapeXml = text => text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/gu, '').replace(/[&<>]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char]);
  const { lastRow, lastCol } = usedRange();
  const columns = widths.slice(0, lastCol + 1).map(width => `<Column ss:AutoFitWidth="0" ss:Width="${width * .75}"/>`).join('');
  const data = rows.slice(0, lastRow + 1).map((row, rowIndex) => {
    const cells = row.slice(0, lastCol + 1).map((value, col) => {
      if (isCovered(rowIndex, col)) return '';
      const merge = contains(merged, rowIndex, col) ? ` ss:MergeAcross="${merged.right - merged.left}" ss:StyleID="Title"` : '';
      const number = /^-?(?:0|[1-9]\d{0,14})(?:\.\d+)?$/.test(value) && value.replace(/\D/g, '').length <= 15;
      return `<Cell${merge}>${value === '' ? '' : `<Data ss:Type="${number ? 'Number' : 'String'}" xml:space="preserve">${escapeXml(value)}</Data>`}</Cell>`;
    }).join('');
    return `<Row ss:AutoFitHeight="0" ss:Height="${heights[rowIndex] * .75}">${cells}</Row>`;
  }).join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<?mso-application progid="Excel.Sheet"?>\n<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles><Style ss:ID="Title"><Alignment ss:Horizontal="Center" ss:Vertical="Center"/><Font ss:Bold="1"/></Style></Styles><Worksheet ss:Name="Trang tính 1"><Table>${columns}${data}</Table></Worksheet></Workbook>`;
  const url = URL.createObjectURL(new Blob([xml], { type: 'application/xml;charset=utf-8' }));
  const link = make('a');
  link.href = url;
  link.download = 'so-theo-doi-sach.xml';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  say('Đã yêu cầu tải tệp so-theo-doi-sach.xml.');
  record('save');
}

function showPrint() {
  const { lastRow, lastCol } = usedRange();
  const table = make('table');
  table.className = 'print-sheet';
  const columns = make('colgroup');
  const printWidths = widths.slice(0, lastCol + 1);
  const totalWidth = printWidths.reduce((sum, width) => sum + width, 0);
  columns.append(...printWidths.map(width => {
    const col = make('col');
    col.style.width = `${width / totalWidth * 100}%`;
    return col;
  }));
  const body = make('tbody');
  for (let row = 0; row <= lastRow; row += 1) {
    const line = make('tr');
    line.style.height = `${heights[row]}px`;
    fillRow(line, row, lastCol + 1, false);
    body.append(line);
  }
  table.append(columns, body);
  find('print-table').replaceChildren(table);
  preview.showModal();
  record('print');
}

function action(name) {
  const zone = selected();
  if (name === 'save') return saveSheet();
  if (name === 'print') return showPrint();
  if (name === 'merge') return mergeCells(zone);
  if (name === 'unmerge') {
    if (!contains(zone, merged?.top, merged?.left)) return say('Hãy chọn ô đã gộp trước.');
    merged = null;
    renderSheet();
    return say('Đã bỏ gộp. Nội dung vẫn nằm trong ô đầu vùng.');
  }
  if (name === 'paste') return pasteCells();
  if (name === 'copy') {
    clipboard = { source: zone, values: rows.slice(zone.top, zone.bottom + 1).map(row => row.slice(zone.left, zone.right + 1)) };
    say(`Đã sao chép ${address.value}. Chọn ô đích để dán.`);
    return record('copy', zone);
  }
  if (name === 'clear') {
    forZone(zone, (row, col) => { rows[row][col] = ''; });
    renderSheet();
    say('Đã xóa dữ liệu; hàng và cột vẫn được giữ lại.');
    return record('clear', zone);
  }
  changeStructure(name);
}

function point(cell) {
  return { row: Number(cell.dataset.row), col: Number(cell.dataset.col) };
}

function resizeAxis(axis, index, size) {
  const column = axis === 'col';
  (column ? widths : heights)[index] = clamp(size, column ? 62 : 30, column ? 340 : 110);
  paintDimensions();
}

function finishResize(axis, index) {
  const column = axis === 'col';
  say(`${column ? `Chiều rộng cột ${colName(index)}` : `Chiều cao hàng ${index + 1}`}: ${(column ? widths : heights)[index]} px.`);
  record(`${axis}-size`, index);
}

sheet.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  const handle = event.target.closest('.resize');
  if (handle) {
    const { axis, index: rawIndex } = handle.parentElement.dataset;
    const index = Number(rawIndex);
    const column = axis === 'col';
    resize = { axis, index, size: (column ? widths : heights)[index], start: column ? event.clientX : event.clientY, id: event.pointerId };
    viewport.classList.add('resizing');
    handle.setPointerCapture(event.pointerId);
    event.preventDefault();
  } else if (event.target.closest('td')) {
    const cell = point(event.target.closest('td'));
    if (event.pointerType === 'touch') {
      drag = { first: cell, id: event.pointerId, touch: true };
    } else {
      drag = { first: event.shiftKey ? anchor : cell, id: event.pointerId };
      setSelection(drag.first, cell);
      viewport.focus({ preventScroll: true });
      event.preventDefault();
    }
  }
});

window.addEventListener('pointermove', event => {
  if (resize?.id === event.pointerId) {
    const coord = resize.axis === 'col' ? event.clientX : event.clientY;
    resizeAxis(resize.axis, resize.index, resize.size + Math.round(coord - resize.start));
  } else if (drag?.id === event.pointerId && !drag.touch) {
    const cell = event.target.closest?.('td[data-row]');
    if (cell && sheet.contains(cell)) setSelection(drag.first, point(cell));
  }
});

function endPointer(event) {
  if (resize?.id === event.pointerId) {
    if (event.type === 'pointercancel') resizeAxis(resize.axis, resize.index, resize.size);
    else finishResize(resize.axis, resize.index);
    resize = null;
    viewport.classList.remove('resizing');
  }
  if (drag?.id === event.pointerId) {
    if (drag.touch && event.type === 'pointerup') setSelection(drag.first);
    drag = null;
  }
}

window.addEventListener('pointerup', endPointer);
window.addEventListener('pointercancel', endPointer);
sheet.addEventListener('click', event => {
  const title = event.target.closest('th[data-axis] button');
  if (title) {
    const { axis, index: rawIndex } = title.parentElement.dataset;
    const index = Number(rawIndex);
    if (axis === 'col') setSelection({ row: 0, col: index }, { row: rows.length - 1, col: index }, axis);
    else setSelection({ row: index, col: 0 }, { row: index, col: widths.length - 1 }, axis);
    say(`Đã chọn ${axis === 'col' ? `cột ${colName(index)}` : `hàng ${index + 1}`}.`);
  }
});
sheet.addEventListener('dblclick', event => {
  if (!event.target.closest('td')) return;
  input.focus();
  input.select();
});

const directions = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
viewport.addEventListener('keydown', event => {
  const direction = directions[event.key];
  if (event.target.matches('.resize') && direction) {
    const { axis, index: rawIndex } = event.target.parentElement.dataset;
    const index = Number(rawIndex);
    const delta = direction[axis === 'col' ? 1 : 0];
    if (!delta) return;
    event.preventDefault();
    resizeAxis(axis, index, (axis === 'col' ? widths : heights)[index] + delta * 8);
    return finishResize(axis, index);
  }
  if (event.target !== viewport && !event.target.matches('th button')) return;
  const shortcut = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  if (shortcut && (key === 'c' || key === 'v')) {
    event.preventDefault();
    return action(key === 'c' ? 'copy' : 'paste');
  }
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault();
    return action('clear');
  }
  if (event.target !== viewport || shortcut || event.altKey) return;
  if (direction) {
    event.preventDefault();
    const origin = event.shiftKey ? end : active();
    const [vertical, horizontal] = direction;
    const startCol = horizontal > 0 && contains(merged, origin.row, origin.col) ? merged.right : origin.col;
    const next = { row: clamp(origin.row + vertical, 0, rows.length - 1), col: clamp(startCol + horizontal, 0, widths.length - 1) };
    setSelection(event.shiftKey ? anchor : next, next);
    revealCell(next);
  } else if (event.key === 'Enter' || event.key === 'F2') {
    event.preventDefault();
    input.focus();
    input.select();
  } else if (event.key.length === 1 && !event.isComposing) {
    event.preventDefault();
    input.focus();
    input.value = event.key;
  }
});

function closeRibbonMenus(except) {
  ribbon.querySelectorAll('details[open]').forEach(menu => {
    if (menu !== except) menu.open = false;
  });
}

function setFileView(open) {
  if (fileView.hidden === !open) return;
  closeRibbonMenus();
  fileView.hidden = !open;
  find('edit-view').hidden = open;
  fileTab.setAttribute('aria-expanded', String(open));
  (open ? find('file-back') : fileTab).focus();
}

function cancelEntry() {
  paintSelection();
  viewport.focus({ preventScroll: true });
}

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !preview.open) {
    if (!fileView.hidden) return setFileView(false);
    const menu = ribbon.querySelector('details[open]');
    if (menu) {
      closeRibbonMenus();
      return menu.querySelector('summary').focus();
    }
    if (event.target === address || event.target === input) return cancelEntry();
  }
  if (!(event.ctrlKey || event.metaKey) || preview.open) return;
  const key = event.key.toLowerCase();
  if (key !== 's' && key !== 'p') return;
  event.preventDefault();
  setFileView(false);
  closeRibbonMenus();
  action(key === 's' ? 'save' : 'print');
});

document.addEventListener('click', event => {
  closeRibbonMenus(event.target.closest('.ribbon-menu'));
});
find('workbook').addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const menu = button.closest('.ribbon-menu');
  if (menu) {
    menu.open = false;
    menu.querySelector('summary').focus({ preventScroll: true });
  }
  setFileView(false);
  action(button.dataset.action);
});
fileTab.addEventListener('click', () => setFileView(true));
find('file-back').addEventListener('click', () => setFileView(false));
find('cancel-entry').addEventListener('click', cancelEntry);
find('formula-bar').addEventListener('submit', event => {
  event.preventDefault();
  if (document.activeElement === address || address.value !== zoneName(selected())) selectAddress();
  else edit();
});
find('print-now').addEventListener('click', () => window.print());
find('reset').addEventListener('click', reset);
reset();
