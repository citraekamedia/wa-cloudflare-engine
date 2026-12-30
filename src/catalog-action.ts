const actionPattern=/^waec:(detail|add):([a-f0-9]{32}):([1-8])$/;
export function parseCatalogAction(text:string){
 const m=actionPattern.exec(text);return m?{action:m[1] as 'detail'|'add',token:m[2],number:Number(m[3])}:undefined;
}
