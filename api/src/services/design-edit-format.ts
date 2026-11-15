import type {Operation} from '@outdeck/design-model';

// Executable native shapes, not a competing Canvas/Canva interchange format.
const example:Operation={op:'node.add',node:{id:'new-unique-id',artboard_id:'actual-page-id',kind:'path',frame:{x:0,y:0,w:100,h:50},path:{commands:[{op:'move',x:0,y:25},{op:'quadratic',x1:50,y1:0,x:100,y:25}]},style:{stroke:{paint:{type:'solid',color:[0.2,0.1,0.3,1]},width:2}}}};
export const nativeEditFormat={
 schema:'outdeck.design/1',
 geometry:'Logical pixels. Artboard frame x/y positions the page in the workspace. Node frame x/y are LOCAL to the parent, or page-local for a root. Child frames are not workspace coordinates. Rotation is degrees. Preserve existing parent IDs and order unless the request changes them.',
 operations:['node.add {node}','node.update {id,patch}','node.replace {node}','node.remove {id,cascade?}','artboard.replace {artboard}'],
 style:'fills: Paint[]; stroke: {paint:Paint,width:number,cap?,join?}; opacity:0..1; corner_radii:{tl,tr,br,bl}. Solid Paint:{type:"solid",color:[r,g,b,a]} with channels 0..1. Gradient:{type:"linear_gradient",from:[x,y],to:[x,y],stops:[{offset,color}]} in normalized coordinates.',
 text:'kind:"text", text:{runs:[{text,font_id,font_size,fill?,letter_spacing?}],align?,vertical_align?,line_height?,wrap?,overflow?}. Use real document font_id; register missing catalog variants. Preserve ALL text and runs for style edits. Font weight/italic is represented by the actual registered font_id, not an invented CSS fontWeight.',
 paths:'kind:"path", path:{commands:[{op:"move",x,y},{op:"line",x,y},{op:"quadratic",x1,y1,x,y},{op:"cubic",x1,y1,x2,y2,x,y},{op:"close"}],fill_rule?}. Coordinates are local to the path node. Use SVG tools to convert SVG d attributes; a d string is not native PathData.',
 resources:'Image nodes use image:{asset_id,fit:"cover"|"contain"|"stretch",crop?}. Use only verified document/returned asset and font IDs. Dedicated tools register fonts, SVGs and images. locked/user_edited/actor/version/permissions belong to the server.',
 example,
};
