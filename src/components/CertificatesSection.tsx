import React from 'react';
import { motion } from 'motion/react';
import { Award, ExternalLink } from 'lucide-react';
import { usePortfolioContent } from '../context/PortfolioContentContext';

export const CertificatesSection: React.FC = () => {
  const { certificates } = usePortfolioContent();

  if (certificates.length === 0) return null;

  return (
    <section
      id="certificates"
      className="py-20 relative bg-gradient-to-b from-sky-50/40 via-white to-amber-50/30 border-t border-sky-200"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl mb-12 text-left">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-100 border border-blue-300 text-blue-900 text-xs font-bold tracking-wide uppercase mb-3 shadow-2xs">
            <Award className="w-3.5 h-3.5 text-blue-700" />
            <span>Achievements</span>
          </div>
          <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-blue-950">
            Certificates & Recognition
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {certificates.map((cert, idx) => (
            <motion.article
              key={cert.id}
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.35, delay: idx * 0.06 }}
              className="rounded-3xl bg-white border border-sky-200 hover:border-amber-300 p-6 shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
            >
              <div>
                {cert.imageUrl && (
                  <div className="w-full h-40 rounded-2xl overflow-hidden border border-sky-200 bg-sky-50 mb-4">
                    <img
                      src={cert.imageUrl}
                      alt={cert.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  </div>
                )}

                <span className="text-[11px] font-bold text-amber-800 uppercase tracking-wider">
                  {cert.issuer}
                  {cert.issueDate ? ` • ${cert.issueDate}` : ''}
                </span>
                <h3 className="font-display font-extrabold text-lg text-blue-950 mt-1">
                  {cert.title}
                </h3>
                {cert.description && (
                  <p className="text-xs text-slate-700 leading-relaxed mt-2">
                    {cert.description}
                  </p>
                )}
              </div>

              {cert.credentialUrl && (
                <div className="mt-4 pt-3 border-t border-sky-100">
                  <a
                    href={cert.credentialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:text-blue-800"
                  >
                    <span>View Credential</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </motion.article>
          ))}
        </div>
      </div>
    </section>
  );
};
