// Minimal, dependency-free DOM for running OcuEd browser modules in Node tests.
// Supports what the Manual Thesis code uses: parsing simple HTML, childNodes/children,
// text, attributes, dataset, classList, and querySelector(All) with tag/.class/#id,
// descendant and child (>) combinators, comma lists and :scope.
const VOID = new Set(['area','base','br','col','embed','hr','img','input','link','meta','source','track','wbr']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–' };
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return ENTITIES[e.toLowerCase()] ?? m;
});
const encodeText = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const encodeAttr = s => encodeText(s).replace(/"/g, '&quot;');

export const Node = { ELEMENT_NODE: 1, TEXT_NODE: 3, COMMENT_NODE: 8 };

class BaseNode {
  constructor(type) { this.nodeType = type; this.parentNode = null; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
}
class TextNode extends BaseNode {
  constructor(text) { super(Node.TEXT_NODE); this.nodeValue = text; }
  get textContent() { return this.nodeValue; }
  set textContent(v) { this.nodeValue = String(v); }
}
class CommentNode extends BaseNode { constructor(t) { super(Node.COMMENT_NODE); this.nodeValue = t; } get textContent() { return ''; } }

export class Element extends BaseNode {
  constructor(tag, ownerDocument) {
    super(Node.ELEMENT_NODE);
    this.tagName = tag.toUpperCase(); this._attrs = new Map(); this.childNodes = []; this.ownerDocument = ownerDocument;
    this.listeners = {}; this.style = {};
  }
  get children() { return this.childNodes.filter(n => n.nodeType === 1); }
  get firstElementChild() { return this.children[0] || null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
  // Like the browser: an array-like list of { name, value }.
  get attributes() { return [...this._attrs].map(([name, value]) => ({ name, value })); }
  getAttribute(n) { return this._attrs.has(n) ? this._attrs.get(n) : null; }
  setAttribute(n, v) { this._attrs.set(n, String(v)); }
  removeAttribute(n) { this._attrs.delete(n); }
  hasAttribute(n) { return this._attrs.has(n); }
  get id() { return this.getAttribute('id') || ''; } set id(v) { this.setAttribute('id', v); }
  get className() { return this.getAttribute('class') || ''; } set className(v) { this.setAttribute('class', v); }
  get classList() {
    const el = this; const list = () => el.className.split(/\s+/).filter(Boolean);
    return { contains: c => list().includes(c), add: (...c) => { el.className = [...new Set([...list(), ...c])].join(' '); },
      remove: (...c) => { el.className = list().filter(x => !c.includes(x)).join(' '); },
      toggle: (c, on) => { const has = list().includes(c); const want = on === undefined ? !has : on; if (want && !has) el.classList.add(c); if (!want && has) el.classList.remove(c); return want; } };
  }
  get dataset() {
    const el = this;
    return new Proxy({}, {
      get: (_, k) => typeof k === 'string' ? el.getAttribute('data-' + k.replace(/[A-Z]/g, m => '-' + m.toLowerCase())) ?? undefined : undefined,
      set: (_, k, v) => { el.setAttribute('data-' + k.replace(/[A-Z]/g, m => '-' + m.toLowerCase()), v); return true; }
    });
  }
  get hidden() { return this.hasAttribute('hidden'); } set hidden(v) { v ? this.setAttribute('hidden', '') : this.removeAttribute('hidden'); }
  get colSpan() { return Number(this.getAttribute('colspan') || 1); }
  get rowSpan() { return Number(this.getAttribute('rowspan') || 1); }
  get src() { return this.getAttribute('src') || ''; } set src(v) { this.setAttribute('src', v); }
  get currentSrc() { return this.src; }
  get alt() { return this.getAttribute('alt') || ''; } set alt(v) { this.setAttribute('alt', v); }
  get href() { return this.getAttribute('href') || ''; } set href(v) { this.setAttribute('href', v); }
  get textContent() { return this.childNodes.map(n => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; this.appendChild(new TextNode(String(v))); }
  get innerText() { return this.textContent; }
  get innerHTML() { return this.childNodes.map(serialize).join(''); }
  set innerHTML(html) { this.childNodes.forEach(c => { c.parentNode = null; }); this.childNodes = []; parseInto(this, String(html), this.ownerDocument); }
  get outerHTML() { return serialize(this); }
  appendChild(n) { if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.push(n); return n; }
  append(...ns) { ns.forEach(n => this.appendChild(typeof n === 'string' ? new TextNode(n) : n)); }
  prepend(...ns) { ns.reverse().forEach(n => { const node = typeof n === 'string' ? new TextNode(n) : n; if (node.parentNode) node.parentNode.removeChild(node); node.parentNode = this; this.childNodes.unshift(node); }); }
  removeChild(n) { const i = this.childNodes.indexOf(n); if (i >= 0) { this.childNodes.splice(i, 1); n.parentNode = null; } return n; }
  insertBefore(n, ref) { if (!ref) return this.appendChild(n); if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.splice(this.childNodes.indexOf(ref), 0, n); return n; }
  replaceWith(...ns) { const p = this.parentNode; if (!p) return; const nodes = ns.map(n => typeof n === 'string' ? new TextNode(n) : n); const i = p.childNodes.indexOf(this); nodes.forEach(n => { if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = p; }); p.childNodes.splice(p.childNodes.indexOf(this), 1, ...nodes); this.parentNode = null; void i; }
  contains(n) { for (let c = n; c; c = c.parentNode) if (c === this) return true; return false; }
  closest(sel) { for (let e = this; e && e.nodeType === 1; e = e.parentNode) if (matches(e, sel, null)) return e; return null; }
  matches(sel) { return matches(this, sel, null); }
  querySelectorAll(sel) { const out = []; walk(this, e => { if (matches(e, sel, this)) out.push(e); }); return out; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter(f => f !== fn); }
  dispatch(type, event = {}) { (this.listeners[type] || []).forEach(fn => fn({ target: this, preventDefault() {}, ...event })); }
  click() { this.dispatch('click'); }
  focus() {} scrollIntoView() {}
}
const walk = (root, fn) => root.children.forEach(c => { fn(c); walk(c, fn); });

function serialize(n) {
  if (n.nodeType === 3) return encodeText(n.nodeValue);
  if (n.nodeType !== 1) return '';
  const tag = n.tagName.toLowerCase();
  const attrs = [...n._attrs].map(([k, v]) => v === '' ? ' ' + k : ' ' + k + '="' + encodeAttr(v) + '"').join('');
  return VOID.has(tag) ? '<' + tag + attrs + '>' : '<' + tag + attrs + '>' + n.childNodes.map(serialize).join('') + '</' + tag + '>';
}

function parseInto(root, html, doc) {
  const stack = [root]; let i = 0;
  const top = () => stack[stack.length - 1];
  while (i < html.length) {
    if (html.startsWith('<!--', i)) { const end = html.indexOf('-->', i + 4); top().appendChild(new CommentNode(html.slice(i + 4, end < 0 ? html.length : end))); i = end < 0 ? html.length : end + 3; continue; }
    if (html[i] === '<' && html[i + 1] === '/') {
      const end = html.indexOf('>', i); const tag = html.slice(i + 2, end).trim().toUpperCase();
      for (let s = stack.length - 1; s > 0; s--) if (stack[s].tagName === tag) { stack.length = s; break; }
      i = end + 1; continue;
    }
    if (html[i] === '<' && /[a-z]/i.test(html[i + 1] || '')) {
      const m = /^<([a-z][a-z0-9-]*)((?:\s+[^\s=>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/i.exec(html.slice(i));
      if (m) {
        const el = new Element(m[1], doc);
        const re = /([^\s=>\/]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/g; let a;
        while ((a = re.exec(m[2]))) { let v = a[2] ?? ''; if (/^["']/.test(v)) v = v.slice(1, -1); el.setAttribute(a[1].toLowerCase(), decode(v)); }
        top().appendChild(el); i += m[0].length;
        if (!VOID.has(m[1].toLowerCase()) && !m[3]) stack.push(el);
        continue;
      }
    }
    const next = html.indexOf('<', i + 1); const text = html.slice(i, next < 0 ? html.length : next);
    top().appendChild(new TextNode(decode(text))); i = next < 0 ? html.length : next;
  }
}

function matchCompound(el, compound, scope) {
  if (compound === ':scope') return el === scope;
  const m = /^([a-z0-9*-]*)((?:[.#][\w-]+|\[[^\]]+\])*)$/i.exec(compound);
  if (!m) throw new Error('mini-dom: unsupported selector part ' + compound);
  if (m[1] && m[1] !== '*' && el.tagName !== m[1].toUpperCase()) return false;
  for (const part of m[2].match(/[.#][\w-]+|\[[^\]]+\]/g) || []) {
    if (part[0] === '.' && !el.classList.contains(part.slice(1))) return false;
    if (part[0] === '#' && el.id !== part.slice(1)) return false;
    if (part[0] === '[') { const [k, v] = part.slice(1, -1).split('='); if (!el.hasAttribute(k)) return false; if (v !== undefined && el.getAttribute(k) !== v.replace(/^["']|["']$/g, '')) return false; }
  }
  return true;
}
function matchChain(el, parts, scope) {
  // parts: [compound, combinator, compound, ...] left to right; match from the right.
  let idx = parts.length - 1;
  if (!matchCompound(el, parts[idx], scope)) return false;
  let cur = el;
  while (idx > 0) {
    const comb = parts[idx - 1], want = parts[idx - 2];
    if (comb === '>') { cur = cur.parentNode; if (!cur || cur.nodeType !== 1 && want !== ':scope') return false; if (!matchCompound(cur, want, scope)) return false; }
    else { let p = cur.parentNode; while (p && !(p.nodeType === 1 && matchCompound(p, want, scope))) p = p.parentNode; if (!p) return false; cur = p; }
    idx -= 2;
  }
  return true;
}
function matches(el, selector, scope) {
  return selector.split(',').some(sel => {
    const parts = sel.trim().replace(/\s*>\s*/g, ' > ').split(/\s+/).flatMap((p, i, arr) => p === '>' ? ['>'] : (i > 0 && arr[i - 1] !== '>' ? [' ', p] : [p]));
    return matchChain(el, parts, scope);
  });
}

export function createDocument(bodyHtml = '') {
  const doc = { readyState: 'complete', listeners: {} };
  doc.documentElement = new Element('html', doc);
  doc.body = new Element('body', doc); doc.documentElement.appendChild(doc.body);
  doc.createElement = tag => new Element(tag, doc);
  doc.createTextNode = t => new TextNode(t);
  doc.getElementById = id => doc.body.querySelector('#' + id);
  doc.querySelector = s => doc.body.querySelector(s);
  doc.querySelectorAll = s => doc.body.querySelectorAll(s);
  doc.addEventListener = (t, fn) => { (doc.listeners[t] ||= []).push(fn); };
  doc.body.innerHTML = bodyHtml;
  return doc;
}
