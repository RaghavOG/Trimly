/** @type {import('lint-staged').LintStagedConfig} */
module.exports = {
  concurrent: true,
  "*.{js,jsx,ts,tsx,json,md,css,scss,yml,yaml}": ["prettier --check"],
  "*.{ts,tsx}": ["eslint --fix"],
};

