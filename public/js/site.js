// Small progressive enhancements. Every page still works without JavaScript.
// Older versions registered the offline worker for the whole site, which could serve stale
// menu code. Remove that one; the field app registers its own, limited to /field.
if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then(regs => regs
  .filter(reg => new URL(reg.scope).pathname === '/').forEach(reg => reg.unregister())).catch(() => {});

document.addEventListener('DOMContentLoaded', () => {
  const password = document.getElementById('password');
  const showPassword = document.getElementById('show-password');
  if (password && showPassword) showPassword.addEventListener('change', () => {
    password.type = showPassword.checked ? 'text' : 'password';
  });

  // Phones: data tables become stacked cards; each cell gets its column name as a label.
  document.querySelectorAll('table.data').forEach(table => {
    const heads = [...table.querySelectorAll('thead th')].map(th => th.textContent.trim());
    table.querySelectorAll('tbody tr').forEach(tr => [...tr.children].forEach((td, i) => { if (heads[i]) td.dataset.label = heads[i]; }));
  });

  // Mobile menu toggle.
  const btn = document.querySelector('.menu-toggle');
  const nav = document.getElementById('site-nav');
  if (btn && nav) btn.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    btn.setAttribute('aria-expanded', String(open));
  });

  // Our work submenu: support touch, keyboard, and pointer users.
  document.querySelectorAll('.nav-dropdown').forEach(dropdown => {
    const toggle = dropdown.querySelector('.nav-dropdown-button');
    if (!toggle) return;
    toggle.addEventListener('click', () => {
      const open = dropdown.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
    });
    dropdown.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        dropdown.classList.remove('open');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.focus();
      }
    });
  });
  document.addEventListener('click', event => {
    document.querySelectorAll('.nav-dropdown.open').forEach(dropdown => {
      if (!dropdown.contains(event.target)) {
        dropdown.classList.remove('open');
        dropdown.querySelector('.nav-dropdown-button')?.setAttribute('aria-expanded', 'false');
      }
    });
  });

  // Inquiry form: only show fields that apply to the chosen inquiry type.
  const form = document.querySelector('[data-inquiry-form]');
  if (form) {
    const type = form.querySelector('#inquiry_type');
    const sync = () => form.querySelectorAll('[data-show-for]').forEach(el => {
      const show = !type.value || el.dataset.showFor.split(' ').includes(type.value);
      el.hidden = !show && !el.classList.contains('has-error');
    });
    type.addEventListener('change', sync);
    sync();
    // Validate on blur, clear the message as soon as the person fixes it.
    form.querySelectorAll('input[required], select[required], textarea[required]').forEach(el => {
      el.addEventListener('blur', () => { if (el.type !== 'checkbox' && !el.value.trim()) el.closest('.field')?.classList.add('has-error'); });
      el.addEventListener('input', () => {
        const f = el.closest('.field');
        if (f) { f.classList.remove('has-error'); f.querySelector('.error-text')?.remove(); el.removeAttribute('aria-invalid'); }
      });
    });
    document.getElementById('error-summary')?.focus();
  }

  // Destructive actions name what they affect and ask first.
  document.querySelectorAll('form[data-confirm]').forEach(f => f.addEventListener('submit', e => {
    if (!window.confirm(f.dataset.confirm)) e.preventDefault();
  }));
});
