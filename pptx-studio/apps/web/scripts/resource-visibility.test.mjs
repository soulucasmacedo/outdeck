import assert from 'node:assert/strict';
import test from 'node:test';
import { visibleResourceIds } from '../../../../design-renderer/web/renderer.ts';

test('only resources belonging to visible nodes and ancestors are required',()=>{
  const document={
    nodes:{
      shown:{id:'shown',kind:'image',image:{asset_id:'shown-image'}},
      hidden:{id:'hidden',kind:'image',visible:false,image:{asset_id:'hidden-image'}},
      group:{id:'group',kind:'group',visible:false},
      child:{id:'child',kind:'image',parent_id:'group',image:{asset_id:'child-image'}},
      text:{id:'text',kind:'text',text:{runs:[{font_id:'font'}]}},
    },
    fonts:{font:{asset_id:'font-file'}},assets:{unused:{id:'unused',kind:'image'}},
  };
  assert.deepEqual([...visibleResourceIds(document)].sort(),['font-file','shown-image']);
});
