// DEV-10 | skill-taxonomy | seed
// Small TEST skill list. The approved dataset will replace it (SRS CONF-03).
// Run: npx tsx src/modules/skill-taxonomy/skill-taxonomy.seed.ts
import 'dotenv/config'; // loads MONGODB_URI from .env
import mongoose from 'mongoose';
import { connectDB } from '../../config/database';
import { MasterSkillModel, SkillAliasModel, SkillRelationModel } from './skill-taxonomy.repository';
import { normalizeSkillText } from './skill-taxonomy.service';
import { SkillCategory, SkillRelationType } from './skill-taxonomy.types';

interface SeedSkill {
  name: string;
  category: SkillCategory;
  domain: string;
  aliases: string[];
}

interface SeedRelation {
  source: string;
  target: string;
  type: SkillRelationType;
  weight: number;
}

// ---------- 20 test skills with their aliases ----------
const SKILLS: SeedSkill[] = [
  // Technical
  { name: 'JavaScript', category: 'TECHNICAL', domain: 'Software Development', aliases: ['JS', 'ECMAScript'] },
  { name: 'TypeScript', category: 'TECHNICAL', domain: 'Software Development', aliases: ['TS'] },
  { name: 'Python', category: 'TECHNICAL', domain: 'Software Development', aliases: ['Python 3', 'Python3'] },
  { name: 'Java', category: 'TECHNICAL', domain: 'Software Development', aliases: ['Core Java'] },
  { name: 'Relational SQL Databases', category: 'TECHNICAL', domain: 'Databases', aliases: ['Relational Databases', 'RDBMS'] },
  { name: 'Deep Learning', category: 'TECHNICAL', domain: 'Artificial Intelligence', aliases: ['DL'] },

  // Tools / Frameworks
  { name: 'React', category: 'TOOLS_FRAMEWORKS', domain: 'Web Development', aliases: ['ReactJS', 'React.js', 'React 18'] },
  { name: 'Node.js', category: 'TOOLS_FRAMEWORKS', domain: 'Web Development', aliases: ['NodeJS', 'Node'] },
  { name: 'PostgreSQL', category: 'TOOLS_FRAMEWORKS', domain: 'Databases', aliases: ['Postgres'] },
  { name: 'MySQL', category: 'TOOLS_FRAMEWORKS', domain: 'Databases', aliases: ['My SQL'] },
  { name: 'Microsoft SQL Server', category: 'TOOLS_FRAMEWORKS', domain: 'Databases', aliases: ['MS SQL Server', 'T-SQL', 'MSSQL'] },
  { name: 'MongoDB', category: 'TOOLS_FRAMEWORKS', domain: 'Databases', aliases: ['Mongo'] },
  { name: 'Docker', category: 'TOOLS_FRAMEWORKS', domain: 'DevOps', aliases: ['Docker Engine'] },
  { name: 'Kubernetes', category: 'TOOLS_FRAMEWORKS', domain: 'DevOps', aliases: ['K8s'] },
  { name: 'TensorFlow', category: 'TOOLS_FRAMEWORKS', domain: 'Artificial Intelligence', aliases: ['Tensor Flow'] },
  { name: 'PyTorch', category: 'TOOLS_FRAMEWORKS', domain: 'Artificial Intelligence', aliases: ['Torch'] },
  { name: 'Microsoft Power BI', category: 'TOOLS_FRAMEWORKS', domain: 'Data Analytics', aliases: ['PowerBI', 'Power BI', 'MS Power BI', 'PBI'] },

  // Domain Knowledge, Certification, Soft / Behavioral
  { name: 'Financial Accounting', category: 'DOMAIN_KNOWLEDGE', domain: 'Finance', aliases: ['Financial Accounts'] },
  { name: 'Project Management Professional', category: 'CERTIFICATION', domain: 'Project Management', aliases: ['PMP'] },
  { name: 'Communication', category: 'SOFT_BEHAVIORAL', domain: 'Interpersonal Skills', aliases: ['Communication Skills'] },
];

// ---------- Links between skills (weights are test values) ----------
const RELATIONS: SeedRelation[] = [
  // PARENT_CHILD: source = parent, target = child
  { source: 'Relational SQL Databases', target: 'PostgreSQL', type: 'PARENT_CHILD', weight: 0.8 },
  { source: 'Relational SQL Databases', target: 'MySQL', type: 'PARENT_CHILD', weight: 0.8 },
  { source: 'Relational SQL Databases', target: 'Microsoft SQL Server', type: 'PARENT_CHILD', weight: 0.8 },
  { source: 'Deep Learning', target: 'TensorFlow', type: 'PARENT_CHILD', weight: 0.8 },
  { source: 'Deep Learning', target: 'PyTorch', type: 'PARENT_CHILD', weight: 0.8 },
  // SIBLING: similar skills at the same level
  { source: 'PostgreSQL', target: 'MySQL', type: 'SIBLING', weight: 0.8 },
  { source: 'TensorFlow', target: 'PyTorch', type: 'SIBLING', weight: 0.75 },
  { source: 'JavaScript', target: 'TypeScript', type: 'SIBLING', weight: 0.8 },
];

async function seed(): Promise<void> {
  await connectDB();

  // Wait until the unique indexes are ready, so duplicates cannot be saved
  await Promise.all([MasterSkillModel.init(), SkillAliasModel.init(), SkillRelationModel.init()]);

  // Remembers name -> skillId, because relations need the IDs
  const skillIds = new Map<string, string>();

  for (const item of SKILLS) {
    const normalizedName = normalizeSkillText(item.name);

    // Create the skill only if it is not in the database yet
    let skill = await MasterSkillModel.findOne({ normalizedName });
    if (!skill) {
      skill = await MasterSkillModel.create({
        name: item.name,
        normalizedName,
        category: item.category,
        domain: item.domain,
      });
    }
    skillIds.set(item.name, skill.skillId);

    // Create the aliases of this skill
    for (const aliasText of item.aliases) {
      const normalizedAlias = normalizeSkillText(aliasText);
      const exists = await SkillAliasModel.exists({ normalizedAlias });
      if (!exists) {
        await SkillAliasModel.create({ skillId: skill.skillId, aliasText, normalizedAlias });
      }
    }
  }

  // Create the links between skills
  for (const item of RELATIONS) {
    const sourceSkillId = skillIds.get(item.source);
    const targetSkillId = skillIds.get(item.target);
    if (!sourceSkillId || !targetSkillId) {
      throw new Error(`Unknown skill in relation: ${item.source} -> ${item.target}`);
    }

    const exists = await SkillRelationModel.exists({ sourceSkillId, targetSkillId });
    if (!exists) {
      await SkillRelationModel.create({
        sourceSkillId,
        targetSkillId,
        relationType: item.type,
        proximityWeight: item.weight,
      });
    }
  }

  // Show what is in the database now
  console.log('Skills:', await MasterSkillModel.countDocuments());
  console.log('Aliases:', await SkillAliasModel.countDocuments());
  console.log('Relations:', await SkillRelationModel.countDocuments());
}

seed()
  .catch((error) => {
    console.error('Seed failed:', error instanceof Error ? error.message : error);
    process.exitCode = 1; // tells the terminal that it failed
  })
  .finally(() => mongoose.disconnect()); // always close the connection