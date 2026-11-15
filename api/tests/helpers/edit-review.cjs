// Semantic judge stub for executor/control tests. Real capture tests live separately.
const {editBoardHash}=require('../../dist/services/design-edit-contract.js');
exports.mockEditReview=async(contract,document,target)=>({before_hash:editBoardHash(contract.baseline,target.artboard_id),after_hash:editBoardHash(document,target.artboard_id),before_pixels:'a'.repeat(64),after_pixels:'b'.repeat(64),changed_pixels:100,review:{verdict:'pass',change_visible:true,request_satisfied:true,text_readable:true,composition_ok:true,summary:'Parecer visual simulado para teste do executor.',issues:[]}});
