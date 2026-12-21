import { registerHooks } from "node:module";

registerHooks({
  resolve: (specifier, context, next) => next(/^\.\.?\/.*\/?[a-z]+$/i.test(specifier) && !/\.\w+$/.test(specifier) ? `${specifier}.ts` : specifier, context),
});
