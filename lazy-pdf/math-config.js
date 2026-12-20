// Local PDF typesetting only. Do not scan the web app or load TeX extensions.
window.MathJax = {
  startup: { typeset: false },
  svg: { fontCache: 'none' },
  tex: { packages: ['base','ams'], maxBuffer: 4096, maxMacros: 500 }
};
