const { transformSync } = require('@swc/core');

module.exports = function workflowLoader(source) {
  return transformSync(source, {
    filename: this.resourcePath,
    jsc: {
      parser: { syntax: 'typescript' },
      target: 'esnext',
      experimental: {
        plugins: [[require.resolve('@workflow/swc-plugin/swc-1.16'), { mode: 'step' }]],
      },
    },
    module: { type: 'commonjs' },
  }).code;
};
