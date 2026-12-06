// Run from packages/api-core. Input is the OpenAPI codegen JSON at the
// repo root; output goes directly into packages/api-core/src/api/.
export default {
  client: "fetch",
  input: "../../openapi/primitive-api.codegen.json",
  output: "src/api",
};
