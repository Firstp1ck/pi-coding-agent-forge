import {SessionManager} from "HOST_SDK";
import {readFileSync,writeFileSync,mkdirSync,existsSync} from "node:fs";
import {createHash} from "node:crypto";
const digest=p=>existsSync(p)?createHash("sha256").update(readFileSync(p)).digest("hex"):null;
const save=(name,v)=>writeFileSync(process.env.EVIDENCE+"/"+name+".json",JSON.stringify(v,null,2));
const snapshot=async ctx=>{
 const file=ctx.sessionManager.getSessionFile(), reopened=file&&existsSync(file)?await SessionManager.open(file):null;
 return {cwd:ctx.cwd,file,header:reopened?.getHeader(),messages:reopened?.buildSessionContext().messages,
 entries:reopened?.getEntries(),leaf:reopened?.getLeafId(),artifacts:reopened?.getArtifactsDir?.(),sha256:file?digest(file):null};
};
export default function(api) {
 let veto=false;
 api.on("session_start",(_e,ctx)=>ctx.ui.notify("CD_PACKAGE_FIXTURE_READY","info"));
 api.on("session_before_switch",()=>veto?{cancel:true}:undefined);
 api.registerCommand("fixture-veto",{handler:(_args,ctx)=>{veto=!veto;ctx.ui.notify("VETO "+veto,"info")}});
 api.registerCommand("fixture-state",{handler:async(args,ctx)=>{save(args,await snapshot(ctx));ctx.ui.notify("SAVED "+args,"info")}});
 api.registerCommand("fixture-branch",{handler:async(_args,ctx)=>{
   const manager=await SessionManager.open(ctx.sessionManager.getSessionFile());
   const leaf=manager.getLeafId();
   manager.appendMessage({role:"user",content:"DISCARDED_BRANCH_MARKER",timestamp:Date.now()});
   manager.branch(leaf);
   manager.appendMessage({role:"user",content:"ACTIVE_BRANCH_MARKER",timestamp:Date.now()});
   if(manager.getArtifactsDir){const dir=manager.getArtifactsDir();mkdirSync(dir,{recursive:true});writeFileSync(dir+"/cd-fixture.txt","SESSION_RESOURCE_MARKER");}
   const result=await ctx.switchSession(manager.getSessionFile());
   save("branch",{result,state:await snapshot(ctx)});ctx.ui.notify("BRANCH_READY","info");
 }});
 api.registerCommand("fixture-exit",{handler:(_args,ctx)=>ctx.shutdown()});
}
