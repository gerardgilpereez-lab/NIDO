(function () {
  var lang = (navigator.language || 'es').slice(0, 2).toLowerCase();
  if (lang !== 'ca' && lang !== 'en') lang = 'es';
  document.documentElement.lang = lang;

  var cards = document.querySelectorAll('[data-lang]');
  for (var i = 0; i < cards.length; i++) {
    cards[i].hidden = cards[i].getAttribute('data-lang') !== lang;
  }

  function retry() { location.reload(); }
  var buttons = document.querySelectorAll('.retry');
  for (var j = 0; j < buttons.length; j++) buttons[j].addEventListener('click', retry);
  window.addEventListener('online', retry);
})();
