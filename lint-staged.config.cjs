/** @type {import('lint-staged').Configuration} */
module.exports = {
  "*.{js,jsx,ts,tsx,json,md,css,scss,yml,yaml}": ["prettier --write"],
  "*.{ts,tsx}": ["eslint --fix --no-warn-ignored"],
};
