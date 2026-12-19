export const english=localStorage.getItem("pz.language")==="en";
document.documentElement.lang=english?"en":"ru";
export const t=(ru:string,en:string)=>english?en:ru;
export const discard=()=>confirm(t("Отменить несохранённые изменения?","Discard unsaved changes?"));
