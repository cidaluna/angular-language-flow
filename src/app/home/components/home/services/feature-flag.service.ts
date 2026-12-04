import { HttpClient, HttpHeaders } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { environment } from '../../../../../environments/environment';
import { FeatureFlags, HarnessFFEvaluation, UserContext } from '../interfaces/home-item.interface';
import { firstValueFrom } from 'rxjs';
import { isValueInList, normalizeString } from '../../../../shared/utils/string.utils';

@Injectable({ providedIn: 'root' })
export class FeatureFlagService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiBaseUrl}/apiFFHarness`;
  private readonly OFF_VARIATION_VALUE = 'off';

  // Signal que armazena a lista de flags vindas do db.json
  private readonly flagsSignal = signal<HarnessFFEvaluation[]>([]);

  constructor() {}

  // Carrega as feature flags antes que a aplicação comece a consultá-las
  async initialize(): Promise<void> {
    try {
      const data = await firstValueFrom(this.http.get<HarnessFFEvaluation[]>(this.baseUrl));
      console.log(":: FF Entrou em initialize recupera todas as FF com data = ", data);
      this.flagsSignal.set(data ?? []);
    } catch (error) {
      this.flagsSignal.set([]);
      console.log(':: FF Erro ao carregar Feature Flags initialize', error);
    }
  }

  // Retorna o valor bruto de uma feature flag string solicitada
  getStringFlag(flagKey: string, defaultValue: string = ''): string {
    // Busca a flag apenas pela chave (sem filtrar o kind ainda)
    const evaluation = this.flagsSignal().find(f => f.flag === flagKey);

    console.log(':: FF getStringFlag - flagKey:', flagKey, '| evaluation:', evaluation);

    // Se a flag existe, mas o contrato veio errado da esteira (ex: veio kind 'boolean' ou 'json')
    if (evaluation && evaluation.kind !== 'string') {
      console.error(`:: FF [ERRO DE CONTRATO] A flag "${flagKey}" foi encontrada, mas o tipo configurado na esteira é "${evaluation.kind}" em vez de "string".`);
      return defaultValue;
    }

    // Se passou pela validação e o valor é uma string válida, retorna o texto bruto
    return evaluation && typeof evaluation.value === 'string' ? evaluation.value : defaultValue;
  }

  // Verifica se o usuário atual está na lista de logons separados por vírgula.
  isLogonEnabled(flagKey: string, currentUser: UserContext ): boolean {
    if (!currentUser) return false;

    const rawListLogons = this.getStringFlag(flagKey);
    console.log(':: FF isLogonEnabled com rawLogonList:', rawListLogons);


    // Se a flag não existir, for vazia ou estiver configurada como 'off', bloqueia direto.
    // O uso do '?.' garante que se rawListLogons for nula, o código não quebra.
    if (!rawListLogons || normalizeString(rawListLogons) === this.OFF_VARIATION_VALUE) {
      console.log(":: FF isLogonEnabled com verify = false (Flag desativada ou vazia)");
      return false;
    }

    // Recupera o logon
    const logon = currentUser.mainframe?.logon;
    if (!logon?.trim()) return false;

    const logonsArray = rawListLogons.split(',');

    return isValueInList(logonsArray, logon);
  }

  // Remove pontuação do CNPJ, padroniza as letras e recupera os 8 primeiros caracteres
  private normalizeCnpjRoot(value: string): string {
    console.log(":: FF normalizedCnpjRoot original: ", value);
    const normalized = value
      .trim()
      .toLowerCase()
      .replace(/[.\s/-]/g, '');

    const isRoot = /^[a-z0-9]{8}$/.test(normalized);
    const isFullCnpj =  /^[a-z0-9]{12}[0-9]{2}$/.test(normalized);

    console.log(":: FF normalizedCnpjRoot normalizado: ", {
      normalized,
      length: normalized.length,
      isRoot,
      isFullCnpj
    });

    if (!isRoot && !isFullCnpj) {
      return '';
    }
    return normalized.slice(0,8);
  }

  // Verifica se o cnpj atual está na lista de cnpj separados por vírgula.
  isCnpjEnabled(flagKey: string, currentUser: UserContext ): boolean {
    if (!currentUser) return false;

    const rawListCnpjs = this.getStringFlag(flagKey);
    console.log(':: FF isCnpjEnabled com rawListCnpjs:', rawListCnpjs);


    // Se a flag não existir, for vazia ou estiver configurada como 'off', bloqueia direto.
    // O uso do '?.' garante que se rawListCnpjs for nula, o código não quebra.
    if (!rawListCnpjs || normalizeString(rawListCnpjs) === this.OFF_VARIATION_VALUE) {
      return false;
    }

    // Recupera o cnpj
    const documentBase = currentUser.mainframe?.documentBase;
    if (!documentBase) return false;

    const currentCnpjRoot = this.normalizeCnpjRoot(documentBase);

    if (!currentCnpjRoot) return false;

    const allowedCnpjs = rawListCnpjs
      .split(',')
      .map(cnpj => this.normalizeCnpjRoot(cnpj))
      .filter(Boolean);

    return allowedCnpjs.includes(currentCnpjRoot);
  }

  isShowCardEnabled(currentUser: UserContext): boolean {
    return (
      this.getBooleanFlag('FF_0202_SHOW_CARDS_ALL')
      || this.isLogonEnabled('FF_0202_SHOW_CARDS_LOGONS', currentUser)
      || this.isCnpjEnabled('FF_0202_SHOW_CARDS_CNPJ', currentUser)
    );
  }

  // Retorna o valor bruto de uma feature flag booleana. Começa como false
  // por padrão; passa a ser controlada via esteira quando a flag for
  // cadastrada no Harness com kind: "boolean".
  getBooleanFlag(flagKey: string, defaultValue: boolean = false): boolean {
    const evaluation = this.flagsSignal().find(f => f.flag === flagKey && f.kind === 'boolean');
    console.log(':: FF BOOLEAN - getBooleanFlag - flagKey:', flagKey, ' | evaluation:', evaluation);

    return evaluation && typeof evaluation.value === 'boolean' ? evaluation.value : defaultValue;
  }

  // Simula a esteira DevSecOps atualizando o valor de uma flag booleana
  // em runtime — sem precisar de novo deploy.
  setBooleanFlag(flagKey: string, newValue: boolean): void {
    console.log(':: FF BOOLEAN - setBooleanFlag - flagKey:', flagKey, ' | newValue:', newValue);

    this.flagsSignal.update((currentFlags) =>
      currentFlags.map((flag) =>
        flag.flag === flagKey && flag.kind === 'boolean'
          ? { ...flag, value: newValue }
          : flag
      )
    );
  }
}
