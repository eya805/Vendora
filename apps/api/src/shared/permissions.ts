export const TENANT_PERMISSIONS: Record<string,string[]> = {
  owner:['membership.read','products.read','products.write','catalog.cost','purchase.post','purchase.read','purchase.correct','purchase.draft','sales.read','sales.draft','sales.confirm','sales.correct','inventory.adjust','reports.profit','pricing.write','parties.read','parties.write','cash.read','cash.write','data.manage','files.use','billing.manage','help.use','team.manage'],
  manager:['membership.read','products.read','products.write','catalog.cost','purchase.post','purchase.read','purchase.correct','purchase.draft','sales.read','sales.draft','sales.confirm','sales.correct','inventory.adjust','reports.profit','pricing.write','parties.read','parties.write','cash.read','cash.write','data.manage','files.use','help.use'],
  sales:['membership.read','products.read','sales.read','sales.draft','sales.confirm','files.use','help.use'],
  stock:['membership.read','products.read','inventory.adjust','files.use','help.use'],
  accountant:['membership.read','products.read','catalog.cost','purchase.read','sales.read','parties.read','cash.read','cash.write','reports.profit','files.use','help.use'],
  viewer:['membership.read','products.read'],
};
export const OPERATOR_PERMISSIONS: Record<string,string[]> = {
  owner:['operator.self','overview.read','org.read','org.manage','user.read','user.manage','subscription.read','subscription.manage','review.read','review.decide','plan.manage','lead.manage','lead.contact','industry.manage','feedback.manage','support.use','analytics.read','finance.record','feature.manage','operator.manage','audit.read','settings.manage','health.read','health.retry'],
  reviewer:['operator.self','overview.read','org.read','subscription.read','review.read','review.decide'],
  support:['operator.self','overview.read','org.read','subscription.read','support.use'],
};
export const hasPerm=(perms:string[],p?:string)=>!p||p==='public'||p==='session'||p==='refresh'||perms.includes(p);
