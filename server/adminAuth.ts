import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { LocalSqliteManager } from './sqliteManager';

export type WorkstationOperatorRole = 'porteiro' | 'administrador';

export interface AdminSessionStatus {
  adminPinConfigured: boolean;
  isAdminAuthenticated: boolean;
  activeOperatorRole: WorkstationOperatorRole;
  activeOperatorName: string;
  sessionExpiresAt: string | null;
  restrictionMessage: string;
}

interface SessionEntry {
  token: string;
  operatorName: string;
  expiresAt: number;
}

const SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutos
const PIN_MIN_LENGTH = 4;
const PIN_MAX_LENGTH = 32;

/**
 * Controle de acesso administrativo local:
 * - Porteiros operam o computador normalmente sem conseguir alterar a conta Google vinculada,
 *   desconectar backups ou ativar envios reais.
 * - Gerente / Administrador desbloqueia a área administrativa com PIN local armazenado com scrypt + salt.
 * - Nenhuma senha administrativa é versionada no código-fonte ou exportada no manifesto.
 */
export class AdminAuthManager {
  private readonly sqlite: LocalSqliteManager;
  private readonly sessions = new Map<string, SessionEntry>();
  private activeOperatorRole: WorkstationOperatorRole = 'porteiro';
  private activeOperatorName = 'João Silva (Porteiro — Turno Diurno)';

  constructor(sqlite: LocalSqliteManager) {
    this.sqlite = sqlite;
  }

  isPinConfigured(): boolean {
    const hash = this.sqlite.getMetadata('admin_pin_hash');
    const salt = this.sqlite.getMetadata('admin_pin_salt');
    return Boolean(hash && salt);
  }

  private hashPin(pin: string, saltHex: string): string {
    return crypto.scryptSync(pin, Buffer.from(saltHex, 'hex'), 32).toString('hex');
  }

  private pruneExpiredSessions(): void {
    const now = Date.now();
    for (const [token, entry] of this.sessions.entries()) {
      if (entry.expiresAt <= now) {
        this.sessions.delete(token);
      }
    }
  }

  private issueSession(operatorName: string): SessionEntry {
    this.pruneExpiredSessions();
    const token = crypto.randomBytes(24).toString('hex');
    const entry: SessionEntry = {
      token,
      operatorName,
      expiresAt: Date.now() + SESSION_TTL_MS,
    };
    this.sessions.set(token, entry);
    this.activeOperatorRole = 'administrador';
    this.activeOperatorName = operatorName;
    return entry;
  }

  setupInitialPin(pin: string, operatorName = 'Carlos Mendes (Gerente Predial)'): SessionEntry {
    if (this.isPinConfigured()) {
      throw new Error('O PIN administrativo já foi configurado. Informe o PIN atual para autenticar.');
    }
    const cleanPin = pin.trim();
    if (cleanPin.length < PIN_MIN_LENGTH || cleanPin.length > PIN_MAX_LENGTH) {
      throw new Error(`O PIN administrativo deve conter entre ${PIN_MIN_LENGTH} e ${PIN_MAX_LENGTH} caracteres.`);
    }
    const saltHex = crypto.randomBytes(16).toString('hex');
    const hashHex = this.hashPin(cleanPin, saltHex);
    this.sqlite.setInternalSecretMetadata('admin_pin_salt', saltHex);
    this.sqlite.setInternalSecretMetadata('admin_pin_hash', hashHex);
    return this.issueSession(operatorName.trim() || 'Gerente Predial');
  }

  verifyAndUnlock(pin: string, operatorName = 'Carlos Mendes (Gerente Predial)'): SessionEntry {
    if (!this.isPinConfigured()) {
      throw new Error('PIN administrativo ainda não definido neste computador.');
    }
    const cleanPin = pin.trim();
    const saltHex = this.sqlite.getMetadata('admin_pin_salt');
    const storedHashHex = this.sqlite.getMetadata('admin_pin_hash');
    if (!saltHex || !storedHashHex) {
      throw new Error('Configuração de autenticação administrativa inconsistente.');
    }
    const candidateHex = this.hashPin(cleanPin, saltHex);
    const a = Buffer.from(candidateHex, 'hex');
    const b = Buffer.from(storedHashHex, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new Error('PIN administrativo incorreto.');
    }
    return this.issueSession(operatorName.trim() || 'Gerente Predial');
  }

  changeAdminPin(currentPin: string, newPin: string): void {
    const cleanNew = newPin.trim();
    if (cleanNew.length < PIN_MIN_LENGTH || cleanNew.length > PIN_MAX_LENGTH) {
      throw new Error(`O novo PIN deve conter entre ${PIN_MIN_LENGTH} e ${PIN_MAX_LENGTH} caracteres.`);
    }
    if (this.isPinConfigured()) {
      const saltHex = this.sqlite.getMetadata('admin_pin_salt')!;
      const storedHashHex = this.sqlite.getMetadata('admin_pin_hash')!;
      const candidate = Buffer.from(this.hashPin(currentPin.trim(), saltHex), 'hex');
      const expected = Buffer.from(storedHashHex, 'hex');
      if (candidate.length !== expected.length || !crypto.timingSafeEqual(candidate, expected)) {
        throw new Error('PIN atual inválido.');
      }
    }
    const newSalt = crypto.randomBytes(16).toString('hex');
    const newHash = this.hashPin(cleanNew, newSalt);
    this.sqlite.setInternalSecretMetadata('admin_pin_salt', newSalt);
    this.sqlite.setInternalSecretMetadata('admin_pin_hash', newHash);
  }

  validateToken(token: string | undefined | null): SessionEntry | null {
    if (!token) return null;
    this.pruneExpiredSessions();
    const entry = this.sessions.get(token);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.sessions.delete(token);
      return null;
    }
    // Renovação deslizante enquanto o administrador está ativo
    entry.expiresAt = Date.now() + SESSION_TTL_MS;
    return entry;
  }

  switchToPorteiro(operatorName: string, adminToken?: string | null): void {
    if (adminToken) {
      this.sessions.delete(adminToken);
    }
    this.activeOperatorRole = 'porteiro';
    this.activeOperatorName = operatorName.trim().slice(0, 80) || 'Porteiro em Turno';
  }

  getStatus(adminToken?: string | null): AdminSessionStatus {
    const validSession = this.validateToken(adminToken);
    const isAdminAuthenticated = Boolean(validSession);
    return {
      adminPinConfigured: this.isPinConfigured(),
      isAdminAuthenticated,
      activeOperatorRole: isAdminAuthenticated ? 'administrador' : 'porteiro',
      activeOperatorName: validSession ? validSession.operatorName : this.activeOperatorName,
      sessionExpiresAt: validSession ? new Date(validSession.expiresAt).toISOString() : null,
      restrictionMessage:
        'A vinculação, troca ou desconexão da conta Google Drive institucional é restrita ao Gerente ou Administrador.',
    };
  }

  requireAdminMiddleware = (req: Request, res: Response, next: NextFunction): void => {
    const token = req.header('X-Admin-Session') ?? undefined;
    const valid = this.validateToken(token);
    if (!valid) {
      res.status(403).json({
        error:
          'Ação restrita ao Gerente ou Administrador. Desbloqueie a sessão administrativa antes de alterar configurações ou vincular o Google Drive.',
        code: 'ADMIN_AUTH_REQUIRED',
      });
      return;
    }
    next();
  };
}
