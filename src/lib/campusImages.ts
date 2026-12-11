import type { University } from '../types/academic';

export interface CampusVisual {
  src: string;
  alt: string;
  caption: string;
  captionAm: string;
}

export const UNIVERSITY_CAMPUS_IMAGES: Record<string, CampusVisual> = {
  UOG: {
    src: '/assets/aistudio/9f8474d335257332e88b50ec6d74da1c_bc12f7da.jpg',
    alt: 'University of Gondar main stone archway entrance gate in Gondar, Ethiopia',
    caption: 'University of Gondar · Main Gate',
    captionAm: 'ጎንደር ዩኒቨርሲቲ · ዋና በር',
  },
  HU: {
    src: '/assets/aistudio/HU012502_23179da9.webp',
    alt: 'Hawassa University landmark academic building surrounded by campus greenery',
    caption: 'Hawassa University · Main Campus',
    captionAm: 'ሀዋሳ ዩኒቨርሲቲ · ዋና ካምፓስ',
  },
  WU: {
    src: '/assets/aistudio/images_ca3eaa05.jpeg',
    alt: 'Wollo University academic complex against the hills of Dessie, Ethiopia',
    caption: 'Wollo University · Dessie Campus',
    captionAm: 'ወሎ ዩኒቨርሲቲ · ደሴ ካምፓስ',
  },
  JU: {
    src: '/assets/aistudio/images__1__3999dee5.jpeg',
    alt: 'Jimma University administration and academic building with landscaped grounds',
    caption: 'Jimma University · Main Campus',
    captionAm: 'ጅማ ዩኒቨርሲቲ · ዋና ካምፓስ',
  },
  WDU: {
    src: '/assets/aistudio/images__2__b0aa2004.jpeg',
    alt: 'Woldia University distinctive geometric entrance gate and avenue',
    caption: 'Woldia University · Main Gate',
    captionAm: 'ወልዲያ ዩኒቨርሲቲ · ዋና በር',
  },
  BDU: {
    src: '/assets/aistudio/wisdom_tower_a01a8a20.jpg',
    alt: 'Bahir Dar University Wisdom Tower campus landmark building',
    caption: 'Bahir Dar University · Wisdom Tower',
    captionAm: 'ባህር ዳር ዩኒቨርሲቲ · ዊዝደም ታወር',
  },
  AAU: {
    src: '/src/assets/images/hero_ethiopian_campus_1796924888185.jpg',
    alt: 'Addis Ababa University campus courtyard in Addis Ababa, Ethiopia',
    caption: 'Addis Ababa University · Sidist Kilo',
    captionAm: 'አዲስ አበባ ዩኒቨርሲቲ · ስድስት ኪሎ',
  },
  ASTU: {
    src: '/src/assets/images/students_engineering_lab_1796924888104.jpg',
    alt: 'Adama Science and Technology University engineering and computing students',
    caption: 'ASTU · Engineering & Computing',
    captionAm: 'አዳማ ሳይንስ እና ቴክኖሎጂ · የምህንድስና ካምፓስ',
  },
  MU: {
    src: '/assets/aistudio/image_e66fe6cb.png',
    alt: 'Mekelle University terraced academic courtyard and bridge walkways in Mekelle, Ethiopia',
    caption: 'Mekelle University · Main Courtyard',
    captionAm: 'መቀሌ ዩኒቨርሲቲ · ዋና ግቢ',
  },
  UU: {
    src: '/assets/aistudio/image_340d76c1.png',
    alt: 'Unity University brick arched main campus entrance gate in Addis Ababa, Ethiopia',
    caption: 'Unity University · Gerji Main Gate',
    captionAm: 'ዩኒቲ ዩኒቨርሲቲ · ገርጂ ዋና በር',
  },
  DU: {
    src: '/assets/aistudio/image_21156931.png',
    alt: 'Dilla University aerial campus view with red-roofed student residences and green highlands',
    caption: 'Dilla University · Campus Panorama',
    captionAm: 'ዲላ ዩኒቨርሲቲ · ዋና ካምፓስ',
  },
  AMU: {
    src: '/assets/aistudio/image_e5571737.png',
    alt: 'Arba Minch University iconic curved white clock tower entrance gate',
    caption: 'Arba Minch University · Main Gate',
    captionAm: 'አርባ ምንጭ ዩኒቨርሲቲ · ዋና በር',
  },
  DBU: {
    src: '/assets/aistudio/image_c6f4166d.png',
    alt: 'Debre Berhan University modern academic building and landscaped pine garden',
    caption: 'Debre Berhan University · Central Library Lawn',
    captionAm: 'ደብረ ብርሃን ዩኒቨርሲቲ · ማዕከላዊ ካምፓስ',
  },
  HRU: {
    src: '/assets/aistudio/image_c939b203.png',
    alt: 'Haramaya University twin-arched stone entrance gate with cultural mosaics',
    caption: 'Haramaya University · Main Gate',
    captionAm: 'ሀረማያ ዩኒቨርሲቲ · ዋና በር',
  },
  AKU: {
    src: '/assets/aistudio/image_022209ff.png',
    alt: 'Aksum University campus landmark stone lettering in Aksum, Ethiopia',
    caption: 'Aksum University · Main Campus',
    captionAm: 'አክሱም ዩኒቨርሲቲ · ዋና ካምፓስ',
  },
  AU: {
    src: '/src/assets/images/ambo_university_campus_1796989683638.jpg',
    alt: 'Ambo University main campus entrance gate and academic complex in Ambo, Oromia, Ethiopia',
    caption: 'Ambo University · Main Campus',
    captionAm: 'አምቦ ዩኒቨርሲቲ · ዋና ካምፓስ',
  },
  DDU: {
    src: '/assets/aistudio/image_bab18ea0.png',
    alt: 'Dire Dawa University circular academic building and white horse monument in Dire Dawa, Ethiopia',
    caption: 'Dire Dawa University · Main Campus Landmark',
    captionAm: 'ድሬዳዋ ዩኒቨርሲቲ · ዋና ካምፓስ',
  },
  WCU: {
    src: '/assets/aistudio/image_c9187469.png',
    alt: 'Wachemo University multi-story brick and white academic complex in Hossana',
    caption: 'Wachemo University · Hossana Campus',
    captionAm: 'ዋቸሞ ዩኒቨርሲቲ · ሆሳዕና ካምፓስ',
  },
  JGU: {
    src: '/assets/aistudio/image_2aa7c31b.png',
    alt: 'Jigjiga University domed conference auditorium with official university crest',
    caption: 'Jigjiga University · Auditorium & Main Campus',
    captionAm: 'ጅግጅጋ ዩኒቨርሲቲ · ዋና ካምፓስ',
  },
  DMU: {
    src: '/assets/aistudio/image_90b015ea.png',
    alt: 'Debre Markos University courtyard with blue tiled fountains and ICT buildings',
    caption: 'Debre Markos University · ICT Courtyard',
    captionAm: 'ደብረ ማርቆስ ዩኒቨርሲቲ · ዋና ካምፓስ',
  },
  ADU: {
    src: '/assets/aistudio/image_691d2093.png',
    alt: 'Adigrat University modern campus center and courtyard fountain in Adigrat, Ethiopia',
    caption: 'Adigrat University · Main Campus',
    captionAm: 'ዓዲግራት ዩኒቨርሲቲ · ዋና ካምፓስ',
  },
};

export function getUniversityCampusVisual(university: Pick<University, 'code' | 'name'>): CampusVisual | null {
  const codeKey = university.code.trim().toUpperCase();
  return UNIVERSITY_CAMPUS_IMAGES[codeKey] ?? null;
}
