// Small progressive enhancements. Every page still works without JavaScript.
document.addEventListener('DOMContentLoaded', () => {
  // Mobile menu toggle.
  const btn = document.querySelector('.menu-toggle');
  const nav = document.getElementById('site-nav');
  if (btn && nav) btn.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    btn.setAttribute('aria-expanded', String(open));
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
