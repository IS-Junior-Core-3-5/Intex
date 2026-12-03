// Applies published image overrides to rendered HTML using the editor's DOM key order.
const voidElements = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const targetTags = new Set(['h1', 'h2', 'h3', 'h4', 'p', 'li', 'button', 'a', 'figcaption', 'span', 'img']);

const escapeAttribute = value => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function updateImageTag(tag, src) {
  let updated = tag.replace(/\s+srcset\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i, '');
  const escaped = `src="${escapeAttribute(src)}"`;
  if (/\ssrc\s*=/i.test(updated)) return updated.replace(/\ssrc\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i, ` ${escaped}`);
  return updated.replace(/\s*\/?\s*>$/, ` ${escaped}>`);
}

function renderPublishedImages(html, values) {
  const root = { children: [], parent: null };
  const stack = [root];
  const tokens = [];
  const tokenPattern = /<!--[\s\S]*?-->|<[^>]+>|[^<]+/g;
  let match;
  while ((match = tokenPattern.exec(html))) {
    const raw = match[0];
    if (!raw.startsWith('<') || raw.startsWith('<!--') || /^<!|^<\?/.test(raw)) {
      if (!raw.startsWith('<')) stack[stack.length - 1].children.push({ text: raw });
      continue;
    }
    const closing = /^<\//.test(raw);
    const tag = raw.match(/^<\/?\s*([a-zA-Z][\w:-]*)/); if (!tag) continue;
    const name = tag[1].toLowerCase();
    if (closing) {
      for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === name) { stack.length = i; break; }
      continue;
    }
    const node = { tag: name, raw, start: match.index, end: match.index + raw.length, children: [], parent: stack[stack.length - 1] };
    node.parent.children.push(node);
    tokens.push(node);
    if (!voidElements.has(name) && !/\/\s*>$/.test(raw)) stack.push(node);
  }
  const textContent = node => node.children.map(child => child.text ?? textContent(child)).join('');
  const hasMainAncestor = node => {
    for (let parent = node.parent; parent; parent = parent.parent) if (parent.tag === 'main') return true;
    return false;
  };
  const hasSiteHeadAncestor = node => {
    for (let parent = node.parent; parent; parent = parent.parent) {
      if (parent.tag === 'header' && /(?:^|\s)site-head(?:\s|$)/.test(parent.raw)) return true;
    }
    return false;
  };
  const targets = tokens.filter(node => {
    if (!hasMainAncestor(node) || hasSiteHeadAncestor(node) || /\sdata-page-edit-skip(?=\s|>|=)/i.test(node.raw)) return false;
    const classes = node.raw.match(/\bclass\s*=\s*("([^"]*)"|'([^']*)')/i);
    const isPageHead = /(?:^|\s)page-head(?:\s|$)/.test(classes?.[2] ?? classes?.[3] ?? '');
    if (!isPageHead && !targetTags.has(node.tag)) return false;
    return isPageHead || node.tag === 'img' || (node.children.every(child => child.text !== undefined) && textContent(node).trim().length > 0);
  });
  const edits = [];
  targets.forEach((node, index) => {
    const value = values?.[`element-${index}`];
    if (node.tag === 'img' && typeof value?.src === 'string') edits.push({ start: node.start, end: node.end, raw: updateImageTag(node.raw, value.src) });
  });
  for (const edit of edits.reverse()) html = html.slice(0, edit.start) + edit.raw + html.slice(edit.end);
  return html;
}

module.exports = { renderPublishedImages };
