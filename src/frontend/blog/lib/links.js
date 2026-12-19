exports.isThemeResource = (url) =>
  /^(?:https:\/\/hexo\.fluid-dev\.com|https:\/\/github\.com\/fluid-dev)(?:\/|$)/.test(url);
