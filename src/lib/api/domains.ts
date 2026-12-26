import { listEnrolledDevices } from "@landscape-router/types/api/enrolled-devices/enrolled-devices.ts";
import { listWanLinks } from "@landscape-router/types/api/wan-link/wan-link.ts";
import {
  createCertAccount, deactivateCertAccount, deleteCertAccount, getCertAccount, listCertAccounts,
  registerCertAccount, updateCertAccount, verifyCertAccount,
} from "@landscape-router/types/api/certificate-accounts/certificate-accounts.ts";
import {
  cancelCert, createCert, deleteCert, getCert, getCertInfo, issueCert, listCerts, listCertTasks,
  renewCert, revokeCert, updateCert,
} from "@landscape-router/types/api/certificates/certificates.ts";
import {
  cancelDdnsJobSync, createDdnsJob, deleteDdnsJob as removeJob, getDdnsJob, listDdnsJobs,
  listDdnsJobStatus, listDdnsTasks, triggerDdnsJobSync, updateDdnsJob,
} from "@landscape-router/types/api/ddns/ddns.ts";
import {
  createProviderProfile, deleteProviderProfile as removeProfile, getProviderProfile, listProviderProfiles,
  updateProviderProfile, validateProviderProfile,
} from "@landscape-router/types/api/dns-provider-profiles/dns-provider-profiles.ts";
import {
  createGatewayRule, deleteGatewayRule as removeRule, getGatewayRule, getGatewayStatus, listGatewayRules,
  restartGateway as restart, updateGatewayRule,
} from "@landscape-router/types/api/gateway/gateway.ts";
import type {
  ApiDdnsJob, CertAccountConfig, CertConfig, DnsProviderCredentialCheckRequest, DnsProviderProfile, HttpUpstreamRuleConfig,
} from "@landscape-router/types/api/schemas/index.ts";
import {
  buildDomainChains, parsedCertificate, prepareAccount, prepareCertificate, prepareDdns, prepareGatewayRule, prepareProvider,
} from "../domain/domains.ts";
import type { ConfigEdit } from "../domain/policy.ts";
import { invalidationKeys } from "../query-keys.ts";
import { capabilityReading, pathSegment } from "./client.ts";
import { executeOptimisticWrite, saveConfig } from "./concurrency.ts";

const keys = invalidationKeys.domains;
const write = <T>(request: () => Promise<T>) => executeOptimisticWrite(request, keys);

async function fetchGateway(signal?: AbortSignal) {
  const [status, rules] = await Promise.all([
    capabilityReading(getGatewayStatus({ signal }), signal), capabilityReading(listGatewayRules({ signal }), signal),
  ]);
  return status && rules && { status, rules };
}

export async function fetchDomainsAndGatewayBundle(signal?: AbortSignal, { includeGateway = false } = {}) {
  const options = { signal };
  const [providers, jobs, statuses, ddnsTasks, accounts, certs, certTasks, gateway] = await Promise.all([
    listProviderProfiles(options), listDdnsJobs(options), listDdnsJobStatus(options), listDdnsTasks(options),
    listCertAccounts(options), listCerts(options), listCertTasks(options), includeGateway ? fetchGateway(signal) : null,
  ]);
  signal?.throwIfAborted();
  return buildDomainChains({ providers, jobs, statuses, ddnsTasks, accounts, certs, certTasks, gateway }, Date.now());
}

export async function fetchDdnsSourceChoices(signal: AbortSignal) {
  const [links, devices] = await Promise.all([listWanLinks({ signal }), listEnrolledDevices({ signal })]);
  return {
    links: links.flatMap(({ id, name, attach_iface_name }) => id ? [{ value: id, label: name || attach_iface_name }] : []),
    devices: devices.flatMap(({ id, name, hostname }) => id ? [{ value: id, label: name || hostname || id }] : []),
  };
}

// Full edit payloads are fetched individually and never mixed into list projections.
export const fetchProviderProfile = (id: string, signal?: AbortSignal): Promise<DnsProviderProfile | null> =>
  getProviderProfile(pathSegment(id), { signal });
export const saveProviderProfile = (...edit: ConfigEdit<DnsProviderProfile>) =>
  saveConfig(prepareProvider(...edit), createProviderProfile, updateProviderProfile, keys);
export const deleteProviderProfile = (id: string) => write(() => removeProfile(pathSegment(id)));
export const checkProviderCredentials = (request: DnsProviderCredentialCheckRequest, signal?: AbortSignal) =>
  validateProviderProfile(request, { signal });

export const fetchDdnsJob = (id: string, signal?: AbortSignal): Promise<ApiDdnsJob | null> =>
  getDdnsJob(pathSegment(id), { signal });
export const saveDdnsJob = (...edit: ConfigEdit<ApiDdnsJob>) =>
  saveConfig(prepareDdns(...edit), createDdnsJob, updateDdnsJob, keys);
export const deleteDdnsJob = (id: string) => write(() => removeJob(pathSegment(id)));
export const syncDdnsJob = (id: string) => write(() => triggerDdnsJobSync(pathSegment(id)));
export const cancelDdnsSync = (id: string) => write(() => cancelDdnsJobSync(pathSegment(id)));

export const fetchCertificateAccount = (id: string, signal?: AbortSignal) => getCertAccount(pathSegment(id), { signal });
export const saveCertificateAccount = (...edit: ConfigEdit<CertAccountConfig>) =>
  saveConfig(prepareAccount(...edit), createCertAccount, updateCertAccount, keys);
export const deleteCertificateAccount = (id: string) => write(() => deleteCertAccount(pathSegment(id)));
export const registerCertificateAccount = (id: string) => write(() => registerCertAccount(pathSegment(id)));
export const verifyCertificateAccount = (id: string) => write(() => verifyCertAccount(pathSegment(id)));
export const deactivateCertificateAccount = (id: string) => write(() => deactivateCertAccount(pathSegment(id)));

export const fetchCertificate = (id: string, signal?: AbortSignal) => getCert(pathSegment(id), { signal });
export const saveCertificate = (...edit: ConfigEdit<CertConfig>) =>
  saveConfig(prepareCertificate(...edit), createCert, updateCert, keys);
export const deleteCertificate = (id: string) => write(() => deleteCert(pathSegment(id)));
export const issueCertificate = (id: string) => write(() => issueCert(pathSegment(id)));
export const renewCertificate = (id: string) => write(() => renewCert(pathSegment(id)));
export const revokeCertificate = (id: string) => write(() => revokeCert(pathSegment(id)));
export const cancelCertificate = (id: string) => write(() => cancelCert(pathSegment(id)));
export async function fetchCertificateInfo(id: string, signal?: AbortSignal) {
  return parsedCertificate(await getCertInfo(pathSegment(id), { signal }), Date.now());
}

export const fetchGatewayRule = (id: string, signal?: AbortSignal): Promise<HttpUpstreamRuleConfig | null> =>
  getGatewayRule(pathSegment(id), { signal });
export const fetchGatewayLastError = async (signal: AbortSignal) =>
  (await getGatewayStatus({ signal }))?.last_error ?? null;
export const saveGatewayRule = (...edit: ConfigEdit<HttpUpstreamRuleConfig>) =>
  saveConfig(prepareGatewayRule(...edit), createGatewayRule, updateGatewayRule, invalidationKeys.gateway);
export const deleteGatewayRule = (id: string) =>
  executeOptimisticWrite(() => removeRule(pathSegment(id)), invalidationKeys.gateway);
export const restartGateway = () => executeOptimisticWrite(() => restart(), invalidationKeys.gateway);
