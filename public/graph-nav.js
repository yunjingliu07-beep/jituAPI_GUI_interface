const clamp = (n, low, high) => Math.max(low, Math.min(n, high));

function element(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function icon(name) {
  const glyph = element('span', 'gn-icon gn-i-' + name);
  glyph.setAttribute('aria-hidden', 'true');
  return glyph;
}

function button(label, className, glyph, showLabel = true) {
  const el = element('button', className);
  el.type = 'button';
  el.title = label;
  el.setAttribute('aria-label', label);
  if (glyph) el.append(icon(glyph));
  if (showLabel) el.append(element('span', '', label));
  return el;
}

function mediaURL(value) {
  if (!value) return null;
  try {
    const url = new URL(value, document.baseURI);
    return url.origin === location.origin && ['https:', 'http:', 'blob:'].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}

function thumbnail(item) {
  const tile = element('div', 'gn-thumbnail');
  const url = mediaURL(item.url);
  const type = String(item.type || '').split('/')[0];
  const kind = {image:'image',video:'play',audio:'audio',text:'text',script:'text'}[type] || 'workflows';
  tile.append(icon(kind));
  if (!url || type !== 'image') return tile;
  const img = element('img');
  img.loading = 'lazy';
  img.alt = '';
  img.onerror = () => img.remove();
  img.src = url;
  tile.append(img);
  return tile;
}

const railItems = [
  ['add', '添加', 'plus'],
  ['workflows', '工作流', 'workflows'],
  ['assets', '资产', 'assets'],
  ['history', '历史', 'clock'],
  ['help', '快捷键', 'keyboard']
];

export function mountGraphNav({studio, surface, onAction, geometry}) {
  const controller = new AbortController();
  const rail = element('nav', 'gn-rail');
  rail.setAttribute('aria-label', '画布创作工具');
  const overlay = element('div', 'gn-overlays');
  const alert = element('div', 'gn-alert');
  alert.setAttribute('role', 'alert');
  alert.hidden = true;
  studio.append(rail, overlay, alert);
  let returnFocus = null, activeTool = null, overlayVersion = 0, alertTimer;
  const tools = new Map();

  function showError(error) {
    alert.textContent = error?.message || '操作未完成，请重试。';
    alert.hidden = false;
    clearTimeout(alertTimer);
    alertTimer = setTimeout(() => { alert.hidden = true; }, 4500);
  }

  function active(action) {
    activeTool = action;
    for (const [key, tool] of tools) tool.setAttribute('aria-expanded', String(key === action));
  }

  function close(restoreFocus = false) {
    overlayVersion++;
    overlay.replaceChildren();
    active(null);
    if (restoreFocus && returnFocus?.isConnected) returnFocus.focus({preventScroll:true});
    returnFocus = null;
  }

  function prepare(content) {
    if (!overlay.firstChild) returnFocus = document.activeElement;
    overlayVersion++;
    overlay.replaceChildren(content);
  }

  for (const [action, label, glyph] of railItems) {
    const tool = button(label, 'gn-rail-btn', glyph);
    tool.dataset.graphTool = action;
    tool.setAttribute('aria-haspopup', action === 'add' ? 'menu' : 'dialog');
    tool.setAttribute('aria-expanded', 'false');
    tool.onclick = async () => {
      if (activeTool === action && overlay.firstChild) { close(true); return; }
      close();
      active(action);
      const r = tool.getBoundingClientRect();
      try { await onAction(action, {clientX:r.right + 10, clientY:r.top}); }
      catch (error) { active(null); showError(error); }
    };
    tools.set(action, tool);
    rail.append(tool);
  }

  function menu(clientX, clientY, entries, label = '画布操作') {
    if (!entries?.length) { close(); return; }
    const list = element('div', 'gn-menu');
    list.setAttribute('role', 'menu');
    list.setAttribute('aria-label', label);
    for (const entry of entries) {
      const item = button(entry.label, 'gn-menu-item');
      item.setAttribute('role', 'menuitem');
      item.disabled = !!entry.disabled;
      item.tabIndex = -1;
      item.onclick = async () => {
        close(true);
        try { await entry.action(); } catch (error) { showError(error); }
      };
      list.append(item);
    }
    prepare(list);
    const r = studio.getBoundingClientRect();
    list.style.left = clamp(clientX-r.left, 6, Math.max(6, studio.clientWidth-list.offsetWidth-6)) + 'px';
    list.style.top = clamp(clientY-r.top, 6, Math.max(6, studio.clientHeight-list.offsetHeight-6)) + 'px';
    const enabled = Array.from(list.querySelectorAll('button:not(:disabled)'));
    enabled[0]?.focus({preventScroll:true});
    list.onkeydown = e => {
      if (['ArrowDown','ArrowUp','Home','End'].includes(e.key) && enabled.length) {
        e.preventDefault();
        let index = enabled.indexOf(document.activeElement);
        if (e.key === 'Home') index = 0;
        if (e.key === 'End') index = enabled.length-1;
        if (e.key === 'ArrowDown') index = (index+1)%enabled.length;
        if (e.key === 'ArrowUp') index = (index-1+enabled.length)%enabled.length;
        enabled[index].focus();
      }
      if (e.key === 'Tab') close();
    };
  }

  function drawer(title) {
    const panel = element('section', 'gn-drawer');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', title);
    const head = element('header', 'gn-heading');
    const exit = button('关闭', 'gn-round', 'close', false);
    exit.onclick = () => close(true);
    head.append(element('h2', '', title), exit);
    panel.append(head);
    prepare(panel);
    return panel;
  }

  function library(title, items = []) {
    const panel = drawer(title);
    const searchBox = element('label', 'gn-search');
    const search = element('input');
    search.type = 'search';
    search.placeholder = '搜索名称或描述';
    search.setAttribute('aria-label', search.placeholder);
    searchBox.append(icon('search'), search);
    const area = element('div', 'gn-library-list');
    const footer = element('footer', 'gn-library-footer');
    const amount = element('span', 'gn-amount');
    amount.setAttribute('aria-live','polite');
    const selectAll = button('全选', 'gn-link');
    const append = button('加入画布', 'gn-primary');
    const download = button('下载', 'gn-secondary');
    const buttons = element('div', 'gn-footer-actions');
    buttons.append(append, download);
    const selection = element('div','gn-selection');
    selection.append(selectAll, amount);
    footer.append(selection, buttons);
    panel.append(searchBox, area, footer);
    const selected = new Set();
    const displayed = new Map();
    const source = Array.from(items);
    let view = [], busy = false;

    function updateSelection() {
      const usable = [...selected];
      const complete = view.length && view.every(item=>selected.has(item));
      selectAll.textContent = complete ? '取消全选' : '全选';
      selectAll.disabled = busy || !view.length;
      amount.textContent = usable.length ? '已选 ' + usable.length + ' 项' : '共 ' + source.length + ' 项';
      append.disabled = busy || !usable.length || usable.some(item=>typeof item.action!=='function');
      download.hidden = !source.some(item=>item.download);
      download.disabled = busy || !usable.length || usable.some(item=>!item.download);
      for (const [item, input] of displayed) {
        input.checked = selected.has(item);
        input.disabled = busy;
        input.closest('.gn-library-row').classList.toggle('gn-selected', input.checked);
      }
    }

    async function perform(entries, action) {
      if (busy) return;
      busy = true;
      if (action === 'download') download.textContent = '正在下载…';
      updateSelection();
      const version = overlayVersion;
      try {
        for (const item of entries) {
          if (version !== overlayVersion) break;
          if (typeof item[action] === 'function') await item[action]();
          else if (action === 'download') {
            const href = mediaURL(typeof item.download === 'string' ? item.download : item.url);
            if (!href) throw Error('素材暂时无法下载。');
            const link = element('a');
            link.href = href;
            link.download = item.label || 'image-meow';
            document.body.append(link);
            link.click();
            link.remove();
          }
          if (action === 'remove') {
            const index = source.indexOf(item);
            if (index >= 0) source.splice(index, 1);
            selected.delete(item);
          }
        }
        if (version === overlayVersion && action === 'action') close(true);
      } catch (error) { showError(error); }
      finally {
        busy = false;
        if (action === 'download') download.textContent = '下载';
        if (version === overlayVersion) render();
      }
    }

    function preview(item) {
      const kind = String(item.type || '').split('/')[0];
      const url = mediaURL(item.url);
      if (!url || !['image','video','audio'].includes(kind)) return;
      const dialog = element('dialog','gn-preview');
      dialog.setAttribute('aria-label','预览 '+item.label);
      const header = element('header','gn-heading');
      const exit = button('关闭预览','gn-round','close',false);
      exit.onclick = () => dialog.close();
      header.append(element('h2','',item.label),exit);
      const media = element(kind === 'image' ? 'img' : kind);
      if (kind === 'image') media.alt = item.label;
      else { media.controls=true; media.preload='metadata'; }
      media.src = url;
      dialog.append(header,media);
      panel.append(dialog);
      dialog.addEventListener('close', ()=>{ dialog.remove(); },{once:true});
      dialog.showModal();
    }

    function render() {
      const query = search.value.trim().toLocaleLowerCase();
      view = source.filter(item=>[item.label,item.detail].some(value=>String(value||'').toLocaleLowerCase().includes(query)));
      area.replaceChildren();
      displayed.clear();
      if (!view.length) {
        area.append(element('p','gn-empty',query ? '没有找到匹配的内容' : '这里暂时没有内容'));
      }
      for (const item of view) {
        const row = element('div', 'gn-library-row');
        const input = element('input', 'gn-checkbox');
        input.type = 'checkbox';
        input.setAttribute('aria-label','选择 '+item.label);
        input.onchange = () => {
          if (input.checked) selected.add(item); else selected.delete(item);
          updateSelection();
        };
        const main = button(item.label, 'gn-item', null, false);
        main.title = '加入画布 · '+item.label;
        main.setAttribute('aria-label',main.title);
        main.disabled = !item.action;
        main.onclick = () => perform([item], 'action');
        const caption = element('span', 'gn-caption');
        caption.append(element('strong','',item.label));
        if (item.detail) caption.append(element('small','',item.detail));
        main.append(thumbnail(item), caption);
        row.append(input, main);
        if (mediaURL(item.url) && ['image','video','audio'].includes(String(item.type||'').split('/')[0])) {
          const show = button('预览 '+item.label, 'gn-round gn-preview-button', 'eye', false);
          show.onclick = () => preview(item);
          row.append(show);
        }
        if (item.remove) {
          const remove = button('移除 '+item.label, 'gn-round gn-remove', 'close', false);
          remove.onclick = () => perform([item], 'remove');
          row.append(remove);
        }
        area.append(row);
        displayed.set(item, input);
      }
      updateSelection();
    }

    selectAll.onclick = () => {
      const complete = view.every(item=>selected.has(item));
      for (const item of view) { if (complete) selected.delete(item); else selected.add(item); }
      updateSelection();
    };
    append.onclick = () => perform([...selected], 'action');
    download.onclick = () => perform([...selected], 'download');
    search.oninput = render;
    render();
    if (window.matchMedia('(pointer:fine)').matches) search.focus({preventScroll:true});
    else panel.querySelector('.gn-round').focus({preventScroll:true});
  }

  function shortcuts() {
    const panel = drawer('画布快捷键');
    const list = element('dl', 'gn-shortcuts');
    const mod = /Mac|iPhone|iPad/i.test(navigator.platform) ? '⌘' : 'Ctrl';
    for (const [label, keys] of [
      ['在此处创建节点',['双击 / Tab']],['节点操作',['右键节点']],
      ['生成器中生成',[mod,'Enter']],
      ['多选节点',['Shift','单击']],['复制 / 粘贴节点',[mod,'C / V']],
      ['节点打组',[mod,'G']],['删除所选节点',['Backspace / Delete']],
      ['撤销',[mod,'Z']],['重做',[mod,'Shift','Z']],
      ['移动视图',['空格 + 拖动 / 中键']],['缩放视图',['滚轮 / 双指']]
    ]) {
      const row = element('div', 'gn-shortcut');
      const value = element('dd');
      keys.forEach(key=>value.append(element('kbd','',key)));
      row.append(element('dt','',label),value);
      list.append(row);
    }
    panel.append(list);
    panel.querySelector('.gn-round').focus({preventScroll:true});
  }

  const mapPanel = element('div', 'gn-map');
  mapPanel.hidden = true;
  const mapHead = element('header');
  mapHead.append(element('strong','','画布导航'));
  const mapExit = button('收起小地图','gn-round','close',false);
  mapHead.append(mapExit);
  const canvas = element('canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', '画布小地图，拖动或使用方向键移动视图');
  mapPanel.append(mapHead, canvas);
  studio.append(mapPanel);
  const zoomBar = studio.querySelector('.board-zoom');
  const mapButton = button('小地图', 'gn-map-button', 'map', false);
  mapButton.setAttribute('aria-expanded','false');
  if (zoomBar) zoomBar.prepend(mapButton); else studio.append(mapButton);
  let projection, frame = 0, drag = null, disposed = false;

  function renderMap() {
    frame = 0;
    if (disposed || mapPanel.hidden) return;
    const g = geometry();
    if (!g || !g.view?.zoom || !g.width || !g.height) return;
    const {view,boxes = []} = g;
    const vp = {x:-view.x/view.zoom, y:-view.y/view.zoom, w:g.width/view.zoom, h:g.height/view.zoom};
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1,3);
    const w = Math.round(width*dpr), h = Math.round(height*dpr);
    if (canvas.width!==w || canvas.height!==h) { canvas.width=w; canvas.height=h; }
    if (!drag) {
      let x = vp.x, y = vp.y, right = x+vp.w, bottom = y+vp.h;
      for (const b of boxes) {
        x = Math.min(x,b.x); y = Math.min(y,b.y);
        right = Math.max(right,b.x+b.w); bottom = Math.max(bottom,b.y+b.h);
      }
      const scale = Math.min((width-20)/Math.max(right-x,1), (height-20)/Math.max(bottom-y,1));
      projection = {scale, ox:(width-(right-x)*scale)/2-x*scale, oy:(height-(bottom-y)*scale)/2-y*scale};
    }
    const {scale,ox,oy} = projection;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,width,height);
    for (const b of boxes) {
      ctx.fillStyle = b.selected ? '#295d41' : '#96ab98';
      ctx.fillRect(ox+b.x*scale,oy+b.y*scale,Math.max(2,b.w*scale),Math.max(2,b.h*scale));
    }
    ctx.fillStyle = 'rgba(53,117,79,.11)';
    ctx.strokeStyle = '#3a7956';
    ctx.lineWidth = 1.5;
    ctx.fillRect(ox+vp.x*scale,oy+vp.y*scale,vp.w*scale,vp.h*scale);
    ctx.strokeRect(ox+vp.x*scale,oy+vp.y*scale,vp.w*scale,vp.h*scale);
  }

  function map() {
    if (!disposed && !mapPanel.hidden && !frame) frame = requestAnimationFrame(renderMap);
  }

  function toggleMap(open) {
    mapPanel.hidden = !open;
    mapButton.setAttribute('aria-expanded',String(open));
    if (open) renderMap();
  }
  mapButton.onclick = () => toggleMap(mapPanel.hidden);
  mapExit.onclick = () => { toggleMap(false); mapButton.focus(); };

  function worldPoint(e) {
    const rect = canvas.getBoundingClientRect();
    return {x:(e.clientX-rect.left-projection.ox)/projection.scale,y:(e.clientY-rect.top-projection.oy)/projection.scale};
  }
  function moveView(x,y) { onAction('panTo',{x,y}); map(); }
  canvas.onpointerdown = e => {
    if (e.button!==0 || drag || !projection) return;
    e.preventDefault();
    const g=geometry(), p=worldPoint(e), zoom=g.view.zoom, w=g.width/zoom, h=g.height/zoom;
    const x=-g.view.x/zoom, y=-g.view.y/zoom;
    const inside=p.x>=x && p.y>=y && p.x<=x+w && p.y<=y+h;
    drag = {id:e.pointerId,dx:inside?x+w/2-p.x:0,dy:inside?y+h/2-p.y:0};
    canvas.setPointerCapture(e.pointerId);
    canvas.focus({preventScroll:true});
    if (!inside) moveView(p.x,p.y);
  };
  canvas.onpointermove = e => {
    if (drag?.id!==e.pointerId) return;
    const p=worldPoint(e);
    moveView(p.x+drag.dx,p.y+drag.dy);
  };
  canvas.onlostpointercapture = () => { drag=null; map(); };
  canvas.onkeydown = e => {
    const deltas = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    if (!deltas[e.key]) return;
    e.preventDefault();
    const g = geometry(), [dx,dy] = deltas[e.key];
    moveView((g.width*(.5+dx*.25)-g.view.x)/g.view.zoom,(g.height*(.5+dy*.25)-g.view.y)/g.view.zoom);
  };

  document.addEventListener('pointerdown', e=>{
    if (overlay.firstChild && !overlay.contains(e.target) && !rail.contains(e.target)) close();
  }, {capture:true, signal:controller.signal});
  document.addEventListener('keydown', e=>{
    if (!overlay.firstChild || e.key!=='Escape' || document.querySelector('dialog[open]')) return;
    e.preventDefault();e.stopImmediatePropagation();close(true);
  }, {capture:true, signal:controller.signal});
  const resize = new ResizeObserver(map);
  resize.observe(surface);
  return {
    menu, close, map, library, shortcuts,
    destroy() {
      disposed=true;
      controller.abort();resize.disconnect();
      cancelAnimationFrame(frame);clearTimeout(alertTimer);
      close();rail.remove();overlay.remove();mapPanel.remove();mapButton.remove();alert.remove();
    }
  };
}
