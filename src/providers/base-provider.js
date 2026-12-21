/**
 * Abstract base contract for all independent Nuvio Omniverse providers
 * (metadata, streaming, youtube, availability, subtitles).
 */

export class BaseProvider {
  constructor(descriptor, deps = {}) {
    if (!descriptor?.id || !descriptor?.name) {
      throw new Error('BaseProvider requires at least { id, name } in descriptor.');
    }
    this.id = descriptor.id;
    this.name = descriptor.name;
    this.category = descriptor.category || 'unknown';
    this.contentTypes = descriptor.contentTypes || [];
    this.regions = descriptor.regions || ['GLOBAL'];
    this.languages = descriptor.languages || [];
    this.maxVerifiedQuality = descriptor.maxVerifiedQuality || null;
    this.subtitleSupport = Boolean(descriptor.subtitleSupport);
    this.requiresApiKey = Boolean(descriptor.requiresApiKey);
    this.playbackVerification = descriptor.playbackVerification || 'not_applicable';

    this.http = deps.http;
    this.cache = deps.cache;
    this.healthMonitor = deps.healthMonitor;
    this.logger = deps.logger?.child({ provider: this.id }) || null;

    if (this.healthMonitor) {
      this.healthMonitor.register(this.getDescriptor());
    }
  }

  isConfigured() {
    return !this.requiresApiKey;
  }

  getDescriptor() {
    return {
      id: this.id,
      name: this.name,
      category: this.category,
      contentTypes: this.contentTypes,
      regions: this.regions,
      languages: this.languages,
      maxVerifiedQuality: this.maxVerifiedQuality,
      subtitleSupport: this.subtitleSupport,
      requiresApiKey: this.requiresApiKey,
      configured: this.isConfigured(),
      playbackVerification: this.playbackVerification,
    };
  }

  /**
   * Executes a provider operation wrapped in circuit-breaker protection.
   */
  async runProtected(fn, options = {}) {
    if (!this.healthMonitor) {
      try {
        const value = await fn();
        return { ok: true, value, skipped: false, error: null };
      } catch (error) {
        if (options.throwOnError) throw error;
        return { ok: false, value: null, skipped: false, error };
      }
    }
    return this.healthMonitor.execute(this.id, fn, options);
  }

  async healthCheck() {
    return { ok: this.isConfigured(), message: this.isConfigured() ? 'ready' : 'api_key_missing' };
  }
}
