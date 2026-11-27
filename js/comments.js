/* global CONFIG */

window.addEventListener('tabs:register', () => {
  const { activeClass, storage } = CONFIG.comments;
  const tabs = [...document.querySelectorAll('.tabs-comment .nav-tabs a')];
  const findTab = name => tabs.find(tab => tab.hash === `#comment-${name}`);
  const savedTab = storage && findTab(localStorage.getItem('comments_active'));
  (savedTab || findTab(activeClass))?.click();
});

if (CONFIG.comments.storage) {
  window.addEventListener('tabs:click', event => {
    if (!event.target.matches('.tabs-comment .tab-content .tab-pane')) return;
    localStorage.setItem('comments_active', event.target.classList[1]);
  });
}
