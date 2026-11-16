// Explicit public resource downloads only. No model calls.
require('./design-font-catalog-builder.cjs').buildFontCatalog().catch(error=>{console.error(error.message);process.exitCode=1;});
