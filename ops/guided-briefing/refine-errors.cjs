const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const file=path.resolve(__dirname,'../../pptx-studio/apps/web/src/App.tsx');let source=fs.readFileSync(file,'utf8');
for(const [before,after] of [
 ["activeStatuses, bytesLabel, dateLabel, progress, statusLabels","activeStatuses, bytesLabel, dateLabel, generationErrorMessage, progress, statusLabels"],
 ["<div className=\"error\">{currentJob.job.errorMessage}</div>","<div className=\"error\" role=\"status\">{generationErrorMessage(currentJob.job.errorMessage)}</div>"],
 ["<strong>{event.message||statusLabels[event.status]}</strong>","<strong>{generationErrorMessage(event.message||statusLabels[event.status]||'Atualização da geração')}</strong>"],
]){assert.equal(source.split(before).length,2,'Expected one matching UI fragment');source=source.replace(before,after);}
fs.writeFileSync(file,source);
