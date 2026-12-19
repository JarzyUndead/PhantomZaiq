declare module "pz-legacy" {
  import type {ComponentType,PropsWithChildren} from "react";
  export const Notifications:ComponentType<PropsWithChildren>, Engine:ComponentType<PropsWithChildren>;
  type Navigation = {onNavigate:(key:string)=>void};
  export const faq:{id:string;question:string;answer:string;tag:string;steps:string[]}[];
  export const license:string,telegram:string,github:string;
  export const History:ComponentType<{points:import("./api").Point[],onClear:()=>void}>;
  export const Integrations:ComponentType<Navigation>;
  export const Title:ComponentType<{subtitle:string}>;
  export const Commands:ComponentType<Navigation & {open:boolean,onClose:()=>void,onOpenOnboarding:()=>void}>;
  export const Welcome:ComponentType<{open:boolean,onClose:()=>void}>;
  export function useEngine():{
    status:{state:string,profileId?:string,profileName?:string,error?:string,startedAt?:string,driver:{filePresent:boolean},duplicatePids:number[]}|null;
    active:boolean;busy:boolean;settings:{gameMode:boolean,quiet:boolean,presetId:string,healthTimeoutMs:number}|null;
    profiles:{id:string,name:string,builtin:boolean}[];
    start(id?:string):Promise<void>;restart():Promise<void>;selectProfile(id:string):Promise<void>;
    toggle():Promise<void>; reloadProfiles():Promise<void>;
  };
  export function useNotices():{push:(kind:"success"|"error"|"info"|"warning",title:string,description?:string)=>void};
}
