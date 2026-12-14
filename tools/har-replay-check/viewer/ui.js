// Only fixed vocabulary and numeric results enter the DOM.
const byId = id => document.getElementById(id);
const put = (id, text) => { byId(id).textContent = text; };
const element = (tag, value, css = '') => {
  const node = document.createElement(tag);
  node.textContent = value;
  node.className = css;
  return node;
};
let zh = navigator.language.toLowerCase().startsWith('zh');
let report, sample, current = 0, generation = 0;
const t = (en, cn) => zh ? cn : en;
const words = {
  same:['Same entry','原记录'], equivalent:['Same result','等价响应'], changed:['Changed','响应变化'],
  pending:['Pending','请求悬停'], incomplete:['Incomplete','录制未完成'], external:['External','外部文件'],
  omitted:['Omitted','内容缺失'], redirect:['Redirect','重定向'], missing:['Missing','目标缺失'],
  cycle:['Loop','循环'], 'bad-location':['Invalid location','地址无效']
};
const desc = k => t(...words[k]);
const review = r => !['same','equivalent','redirect'].includes(r.kind);
const pageSize = 40;
function explain(r) {
  const evidence = [];
  if (r.ties > 1) evidence.push(t(r.ties + ' tied, earliest wins', r.ties + ' 条同分，取最早'));
  else if (r.eligible > 1) evidence.push(t('Highest header score', '请求头得分最高'));
  if (r.differences.includes('body')) evidence.push(t('Different bytes', '响应内容不同'));
  if (r.differences.includes('location')) evidence.push(t('Different Location', '跳转地址不同'));
  if (r.differences.includes('status')) evidence.push(t('Different status', '状态码不同'));
  if (r.absentText && r.kind !== 'omitted') evidence.push(t('Absent text treated as empty', '缺失的正文按空内容处理'));
  if (r.kind === 'incomplete') evidence.push(t('Unfinished source', '原录制没有完成'));
  if (r.kind === 'pending') evidence.push(t('Selected status −1', '选中状态为 −1'));
  if (r.kind === 'redirect') evidence.push(t('First hop #', '首跳 #') + r.first);
  if (r.missingAt) evidence.push(t('Missing bytes at ', '缺失正文的记录 ')+r.missingAt.map(n=>'#'+n).join(', '));
  if (r.kind === 'external' || r.kind === 'omitted') evidence.push(t('Embed content to check', '请嵌入内容再检查'));
  if (['missing','bad-location','cycle'].includes(r.kind)) evidence.push(t('Check redirect path', '检查重定向路径'));
  return evidence.join(' · ') || t('Single match', '单条匹配');
}
function table() {
  const filter = byId('filter').value;
  const rows = report.results.filter(r => filter === 'all' || (filter === 'review' ? review(r) : r.kind === 'changed'));
  const body = byId('rows');
  body.replaceChildren();
  if (!rows.length) {
    const tr = element('tr',''), td = element('td',t('No requests in this filter.', '当前筛选下没有请求。'));
    td.colSpan = 5; tr.append(td); body.append(tr);
  }
  for (const r of rows.slice(current, current + pageSize)) {
    const tr = element('tr','', review(r) ? 'warn' : '');
    const mark = element('td','');
    mark.append(element('span',desc(r.kind),'tag'));
    tr.append(element('td','#' + r.id + '  ' + r.method),
      element('td',r.selected ? '#' + r.selected : '—'),
      element('td',r.recorded + ' → ' + (r.status ?? '—')), mark, element('td',explain(r)));
    body.append(tr);
  }
  put('range', (rows.length ? current + 1 : 0) + '–' + Math.min(current + pageSize,rows.length) + ' / ' + rows.length);
  byId('next').disabled = current + pageSize >= rows.length;
  byId('prev').disabled = current === 0;
}
function render() {
  document.documentElement.lang = zh ? 'zh-CN' : 'en';
  put('lang', t('中文','English'));
  put('local',t('Local analysis','本地分析'));
  put('title',t('Does replay return the right response?', '回放拿到的是当时的响应吗？'));
  put('intro',t('Try the cart example or open a Playwright HAR. Each recorded request is matched against the entire file, in capture order.',
    '试试购物车案例，或打开 Playwright 的 HAR 文件。工具按录制顺序，将每次请求与整个文件中的候选记录匹配。'));
  put('choose',t('Open HAR','打开 HAR'));
  put('before',t('Cart example','购物车示例'));
  put('after',t('Try the phase fix','查看分阶段后的示例'));
  put('privacy',t('Drop a plain .har file here, up to 32 MiB. No upload. No attached files are opened.',
    '可拖放 32 MiB 以内的纯文本 .har 文件。内容仅在本地处理，不读取附件。'));
  put('detail',t('Request matches','逐条匹配'));
  put('save',t('Save JSON','导出 JSON'));
  put('prev',t('Previous','上一页')); put('next',t('Next','下一页'));
  byId('filter').setAttribute('aria-label', t('Filter results','筛选结果'));
  ['All requests','Review','Changed'].forEach((s,i) =>
    byId('filter').options[i].textContent = t(s,['全部请求','需要复核','响应变化'][i]));
  ['Request','Selected','HTTP status','Result','Evidence'].forEach((s,i) =>
    put('c' + i, t(s,['请求','最终选中','状态码','结果','判断依据'][i])));
  put('source', sample === 0 ? t('EXAMPLE / CART','示例 · 购物车') :
    sample === 1 ? t('EXAMPLE / CART WITH PHASES','示例 · 已区分前后阶段') : t('LOCAL HAR','本地录制'));
  const {counts,plan} = report;
  const numbers = [report.total,counts.changed || 0,counts.pending || 0,
    ['external','omitted','incomplete','missing','bad-location','cycle'].reduce((n,k)=>n+(counts[k]||0),0)];
  ['Requests','Changed responses','Pending selections','Other checks'].forEach((s,i) => {
    put('s'+i,t(s,['请求总数','响应变化','选中悬停响应','其他待复核'][i])); put('n'+i,numbers[i]);
  });
  const rail = byId('rail');
  rail.replaceChildren();
  rail.hidden = report.total > 12;
  if (!rail.hidden) for (const r of report.results) {
    const mark = plan?.cuts.some(c => c.after === r.id - 1) || (sample === 1 && r.id === 4);
    const block = element('div','#' + r.id + ' → ' + (r.selected ? '#' + r.selected : '—'),
      'segment' + (review(r) ? ' warn' : '') + (mark ? ' mark' : ''));
    block.append(element('div',desc(r.kind))); rail.append(block);
  }
  byId('plan').className = report.results.some(review) ? 'caution' : '';
  if (sample === 0) {
    put('hint',t('All six responses say 200. Three return stale data.', '6 次都返回 200，其中 3 次却拿到了旧数据。'));
    put('action',t('The cart, stock and reservation changed after #3. The last three requests select the earlier responses. Try the phase fix to distinguish the two states with one header.',
      '第 3 条之后，购物车、库存和预订状态发生了变化。后三次请求仍选中了前三条响应。点击上方“查看分阶段后的示例”，观察添加一个阶段标记后的结果。'));
  } else if (sample === 1) {
    put('hint',t('One phase change restores all three responses.', '一次阶段切换，三条响应全部恢复。'));
    put('action',t('The example sets X-Test-Phase to before for #1–3 and after for #4–6, both in the fixture and on replay. Each request now selects its own response.',
      '录制和回放时，第 1–3 条请求使用 X-Test-Phase 为 before，第 4–6 条使用 after。现在每条请求都能选中当时的响应。'));
  } else if (counts.omitted) {
    const ids = new Set(report.results.flatMap(r => r.missingAt || []));
    put('hint', t(ids.size + (ids.size === 1 ? ' missing body' : ' missing bodies') +
      ' · ' + counts.omitted + (counts.omitted === 1 ? ' affected lookup' : ' affected lookups'),
      ids.size + ' 条记录缺少正文，影响 ' + counts.omitted + ' 次匹配。'));
    put('action', t('Check these entries before changing replay order. Wait for downloads to finish when recording.',
      '请先检查缺失正文的记录，再考虑调整回放顺序。重新录制时请等待响应下载完成。'));
  } else if (plan) {
    const list = plan.cuts.slice(0,10).map(c=>'#'+c.after).join(', ') + (plan.cuts.length>10?' …':'');
    put('hint',t('Try a new phase after ', '可尝试在这些记录后切换阶段 ')+list);
    put('action',t('Simulation with a fresh header on both sides leaves ' + plan.remainingCompleted.length +
      ' unresolved completed requests and ' + plan.pendingAfter + ' pending selections. Check concurrency before changing a test.',
      '录制和回放同时加上新请求头后，模拟结果仍有 ' + plan.remainingCompleted.length + ' 条已完成请求未解决，' +
      plan.pendingAfter + ' 条会选中悬停响应。请结合并发情况复核。'));
  } else if (report.results.some(review)) {
    put('hint',t('Review the selected entries.', '请复核被选中的记录。'));
    put('action',t('Compare the numbered entries locally. Check duplicate headers, unfinished responses and external content. This file has not been modified.',
      '在本地按编号对照原文件，重点查看重复请求头、未完成响应和外部内容。工具没有修改原文件。'));
  } else {
    put('hint',t('No differences detected in this model.', '在当前匹配规则下未检测到差异。'));
    put('action',t('Live headers or routing rules may still change the result.', '真实请求头或路由规则仍可能改变结果。'));
  }
  put('explain',t('Numbers start at 1. The comparison uses recorded headers and non-navigation lookups. It checks status, response bytes and redirect targets. It does not run a browser or compare other response headers. Reports omit raw URLs, headers and bodies.',
    '编号从 1 开始。检查使用录制的请求头，按非导航请求模拟，比较状态码、响应字节与重定向目标。工具不运行浏览器，不比较其他响应头。导出报告不含原始网址、请求头或正文。'));
  table();
}
function show(data, which) {
  report = audit(data); sample = which; current = 0;
  byId('error').hidden = true;
  byId('filter').value = 'all';
  render();
}
async function readInput(file) {
  if (!file) return;
  const token = ++generation;
  try {
    if (file.size > 32 * 1024 * 1024) throw new Error();
    const text = new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    if (token === generation) show(parseHar(text), null);
  } catch {
    if (token !== generation) return;
    put('error',t('Could not read that HAR. Use embedded JSON under 32 MiB. The previous result is still shown.',
      '读取失败，请使用 32 MiB 以内、嵌入内容的 JSON HAR。下方保留上次结果。'));
    byId('error').hidden = false;
  }
}
byId('lang').onclick = () => { zh = !zh; render(); };
byId('before').onclick = () => { generation++; show(demos[0],0); };
byId('after').onclick = () => { generation++; show(demos[1],1); };
byId('next').onclick = () => { current += pageSize; table(); };
byId('prev').onclick = () => { current = Math.max(0,current-pageSize); table(); };
byId('filter').onchange = () => { current = 0; table(); };
byId('file').onchange = e => { readInput(e.target.files[0]); e.target.value = ''; };
document.ondragover = e => { e.preventDefault(); document.body.classList.add('drag'); };
document.ondragleave = () => document.body.classList.remove('drag');
document.ondrop = e => { e.preventDefault(); document.ondragleave(); readInput(e.dataTransfer.files[0]); };
byId('save').onclick = () => {
  const link = document.createElement('a');
  const blob = new Blob([JSON.stringify(report,null,2)], { type:'application/json' });
  link.href = URL.createObjectURL(blob); link.download = 'har-replay-report.json';
  link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
show(demos[0],0);
