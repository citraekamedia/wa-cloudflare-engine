const actionPattern=/^waec:(detail|add):([a-f0-9]{32}):([1-8])(?::([1-3]))?$/;
export function parseCatalogAction(text:string){
 const m=actionPattern.exec(text);if(!m||(m[1]==='detail'&&m[4]))return;
 return {action:m[1] as 'detail'|'add',token:m[2],number:Number(m[3]),quantity:Number(m[4]??1)};
}
