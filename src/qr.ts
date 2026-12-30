import QRCode from 'qrcode/lib/core/qrcode.js';
export function qrSvg(value:string):string {
 const matrix=QRCode.create(value,{errorCorrectionLevel:'M'}).modules;
 const size=matrix.size, dimension=size+8;
 let path='';
 for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(matrix.data[y*size+x])path+='M'+(x+4)+' '+(y+4)+'h1v1h-1z';
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+dimension+' '+dimension+'" shape-rendering="crispEdges"><rect width="'+dimension+'" height="'+dimension+'" fill="#fff"/><path d="'+path+'" fill="#000"/></svg>';
}
