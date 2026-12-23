import { h, icon, fold } from './util.js';

let seq = 0;
/**
 * Ô chọn gõ tìm được. options(): [{ value, label, count }] lấy lúc mở; get/set: giá trị đang chọn, '' là không lọc.
 * Bàn phím: mũi tên để di chuyển, Enter để chọn, Esc để đóng.
 */
export function combobox({ label, options, get, set }) {
  const id = `cb${seq += 1}`;
  let items = [];
  let at = 0;
  const list = h('ul', { class: 'cb-list', id, role: 'listbox', 'aria-label': label, hidden: true, onmousedown: (e) => e.preventDefault() });
  const input = h('input', {
    class: 'in', role: 'combobox', 'aria-label': label, 'aria-expanded': 'false', 'aria-controls': id, 'aria-autocomplete': 'list', autocomplete: 'off', placeholder: label,
    onfocus: () => { input.select(); open(''); }, onclick: () => { if (list.hidden) open(''); }, oninput: () => open(input.value),
    onblur: () => { close(); refresh(); },
    onkeydown: (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (list.hidden) { open(''); return; }
        at = Math.max(0, Math.min(items.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)));
        mark();
      } else if (e.key === 'Enter' && !e.isComposing && !list.hidden) {
        e.preventDefault();
        if (items[at]) choose(items[at].value);
      } else if (e.key === 'Escape' && !list.hidden) { e.stopPropagation(); e.preventDefault(); close(); refresh(); }
    },
  });
  const clear = h('button', { type: 'button', class: 'cb-clear', title: `Bỏ lọc ${label}`, 'aria-label': `Bỏ lọc ${label}`, onclick: () => choose('') }, icon('close'));
  const box = h('div', { class: 'cb' }, input, clear, h('span', { class: 'cb-arrow' }, icon('down')), list);

  const mark = () => {
    [...list.children].forEach((el, i) => { el.classList.toggle('at', i === at); });
    const el = list.children[at];
    if (items.length && el) { input.setAttribute('aria-activedescendant', el.id); el.scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
  };
  const choose = (value) => { set(value); close(); refresh(); };
  function open(query) {
    const words = fold(query).split(/\s+/).filter(Boolean);
    const found = options().filter((o) => words.every((w) => fold(o.label).includes(w)));
    items = words.length ? found : [{ value: '', label: 'Tất cả' }, ...found];
    at = Math.max(0, words.length ? 0 : items.findIndex((o) => o.value === get()));
    list.replaceChildren(...(items.length ? items.map((o, i) => h('li', { id: `${id}-${i}`, role: 'option', 'aria-selected': String(o.value === get()), onclick: () => choose(o.value) },
      h('span', {}, o.label), o.count !== undefined && h('small', {}, o.count))) : [h('li', { class: 'none' }, 'Không có')]));
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    mark();
  }
  function close() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }
  function refresh() {
    if (document.activeElement === input && !list.hidden) return;
    const value = get();
    input.value = value ? options().find((o) => o.value === value)?.label ?? value : '';
    box.classList.toggle('active', Boolean(value));
    clear.hidden = !value;
  }
  refresh();
  return { box, refresh };
}
