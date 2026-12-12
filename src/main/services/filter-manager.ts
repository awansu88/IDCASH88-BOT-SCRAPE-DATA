import { FilterProfile } from '../../types/filter-profile';
import { ConfigManager } from './config-manager';
import { getLogger } from './logger-service';
import { profileTag } from '../../utils/safe-diagnostics';

export class FilterManager {
  private filters: FilterProfile[] = [];
  
  constructor(private configManager: ConfigManager) {}
  
  async loadProfiles(): Promise<void> {
    this.filters = await this.configManager.loadFilterProfiles();
    getLogger().info(`Loaded ${this.filters.length} filter profiles`);
  }
  
  useCommittedProfiles(profiles: FilterProfile[]): void {
    this.filters = profiles;
  }

  getEnabledProfiles(): FilterProfile[] {
    return this.filters
      .filter(f => f.enabled)
      .sort((a, b) => a.priority - b.priority);
  }
  
  getAllProfiles(): FilterProfile[] {
    return [...this.filters];
  }
  
  async createProfile(profile: Omit<FilterProfile, 'id'>): Promise<FilterProfile> {
    const newProfile: FilterProfile = {
      id: this.generateId(),
      ...profile
    };
    
    const current = this.configManager.loadConfiguration();
    const next = [...current.filterProfiles, newProfile];
    this.configManager.commitConfiguration({ filterProfiles: next }, current.revision);
    this.filters = next;
    getLogger().info(`Created filter: ${profileTag(newProfile.name)}`);
    
    return newProfile;
  }
  
  async updateProfile(id: string, updates: Partial<FilterProfile>): Promise<void> {
    const current = this.configManager.loadConfiguration();
    const previous = current.filterProfiles.find(profile => profile.id === id);
    if (!previous) throw new Error(`Filter not found: profileTag=${profileTag(id)}`);
    const next = current.filterProfiles.map(profile => profile.id === id ? { ...profile, ...updates, id } : profile);
    this.configManager.commitConfiguration({ filterProfiles: next }, current.revision);
    this.filters = next;
    getLogger().info(`Updated filter: ${profileTag(previous.name)}`);
  }

  async deleteProfile(id: string): Promise<void> {
    const current = this.configManager.loadConfiguration();
    const previous = current.filterProfiles.find(profile => profile.id === id);
    if (!previous) throw new Error(`Filter not found: profileTag=${profileTag(id)}`);
    const next = current.filterProfiles.filter(profile => profile.id !== id);
    this.configManager.commitConfiguration({ filterProfiles: next }, current.revision);
    this.filters = next;
    getLogger().info(`Deleted filter: ${profileTag(previous.name)}`);
  }

  private generateId(): string {
    return `filter_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}
