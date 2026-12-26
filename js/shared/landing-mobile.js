(() => {
  const mobile = matchMedia('(max-width:959px)');
  const short = matchMedia('(max-height:769px) and (prefers-reduced-motion:no-preference)');
  const track = document.querySelector('#hiw-scroll-track');
  const intro = track?.querySelector('.hiw-head-copy');
  const story = intro?.parentElement;
  const title = document.querySelector('#site-footer .ef-headline');
  const mark = document.querySelector('#site-footer .ef-wordmark-stage');
  const start = () => {
    const original = title && Array.from(title.children);
    const split = original?.findIndex(c => c.textContent === '.');
    function arrange() {
      if (intro) {
        if (mobile.matches && short.matches) {
          intro.classList.add('container','hiw-mobile-intro');
          track.before(intro);
        } else if (intro.classList.contains('hiw-mobile-intro')) {
          intro.classList.remove('container','hiw-mobile-intro');
          story.prepend(intro);
        }
      }
      if (split > 0 && original[split+1]?.textContent.trim() === '') {
        if (mobile.matches && !title.querySelector('.ef-phrase')) {
          const lines = [original.slice(0,split+1),original.slice(split+2)].map(chars => {
            const line = document.createElement('span');
            line.className = 'ef-phrase';
            line.append(...chars);
            return line;
          });
          title.replaceChildren(...lines);
        } else if (!mobile.matches && title.querySelector('.ef-phrase')) {
          title.replaceChildren(...original);
        }
      }
    }
    arrange();
    mobile.addEventListener('change',arrange);
    short.addEventListener('change',arrange);
    if (mark && 'IntersectionObserver' in window) {
      mark.classList.add('await-mark');
      new IntersectionObserver(([entry]) => {
        mark.classList.toggle('await-mark', !entry.isIntersecting);
      }).observe(mark);
    }
  };
  if (!title || title.querySelector('.ef-head-char')) start();
  else {
    const watcher = new MutationObserver(() => {
      if (title.querySelector('.ef-head-char')) { watcher.disconnect(); start(); }
    });
    watcher.observe(title,{childList:true});
  }
})();
