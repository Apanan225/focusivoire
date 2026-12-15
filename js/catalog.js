// Levels, classes and subjects, mirrored from niveaux.html.
// Keys are stored on documents; labels can change freely.
export const LEVELS = {
  lycee: {
    label: "Lycée",
    classes: { seconde: "Seconde", premiere: "Première", terminale: "Terminale" },
    subjects: {
      maths: "Mathématiques",
      "physique-chimie": "Physique-Chimie",
      svt: "SVT",
      francais: "Français",
    },
  },
  concours: {
    label: "Concours",
    classes: { entree: "Concours d'entrée", troisieme: "3e", terminale: "Terminale" },
    subjects: {
      inphb: "INPHB",
      ensea: "ENSEA",
      esatic: "ESATIC",
      olympiade: "Olympiade",
      "miss-math": "Miss Math",
    },
  },
  prepa: {
    label: "Classes préparatoires",
    classes: { prepa1: "1re année", prepa2: "2e année" },
    subjects: {
      maths: "Mathématiques",
      "physique-chimie": "Physique-Chimie",
      informatique: "Informatique",
      francais: "Français",
    },
  },
  universite: {
    label: "Université",
    classes: { l1: "Licence 1", l2: "Licence 2", l3: "Licence 3", m1: "Master 1", m2: "Master 2" },
    subjects: {
      economie: "Économie",
      informatique: "Informatique",
      maths: "Mathématiques",
      autre: "Autre",
    },
  },
};

export const KINDS = {
  devoir: "Devoir",
  examen: "Examen",
  cours: "Cours",
  corrige: "Corrigé",
};

export function levelLabel(level) {
  return LEVELS[level]?.label ?? level;
}
export function subjectLabel(level, subject) {
  return LEVELS[level]?.subjects[subject] ?? subject;
}
export function classeLabel(level, classe) {
  return LEVELS[level]?.classes[classe] ?? classe;
}

// Icons shown on the big subject buttons.
export const SUBJECT_ICONS = {
  maths: "📐",
  "physique-chimie": "⚗️",
  svt: "🌿",
  francais: "📖",
  "histoire-geo": "🌍",
  anglais: "💬",
  philosophie: "💭",
  informatique: "💻",
  economie: "📈",
  autre: "📚",
  inphb: "🏛️",
  ensea: "📊",
  esatic: "📡",
  olympiade: "🏅",
  "miss-math": "👑",
};

export function subjectIcon(subject) {
  return SUBJECT_ICONS[subject] ?? "📄";
}
