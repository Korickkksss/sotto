(() => {
  'use strict';

  const form = document.getElementById('landing-form');
  const input = document.getElementById('q');

  form.addEventListener('submit', event => {
    event.preventDefault();
    window.location.href = `search.html?q=${encodeURIComponent(input.value.trim())}`;
  });
})();
