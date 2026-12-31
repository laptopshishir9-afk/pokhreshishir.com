import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Briefcase, CheckCircle2, Clock, ShoppingBag } from 'lucide-react';
import { usePortfolioContent } from '../context/PortfolioContentContext';
import { COLLECTIONS } from '../utils/portfolioFirestore';
import { ServiceOrderModal } from './ServiceOrderModal';

export const ServicesSection: React.FC = () => {
  const { services, refreshCollection } = usePortfolioContent();
  const [orderServiceId, setOrderServiceId] = useState<string | null>(null);

  const activeServices = useMemo(
    () => services.filter((service) => service.active === true),
    [services]
  );

  if (activeServices.length === 0) return null;

  return (
    <section
      id="services"
      className="py-20 relative bg-white border-t border-sky-200"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl mb-12 text-left">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-950 text-xs font-bold tracking-wide uppercase mb-3 shadow-2xs">
            <Briefcase className="w-3.5 h-3.5 text-blue-700" />
            <span>Services</span>
          </div>
          <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-blue-950">
            What I Can Help Build
          </h2>
          <p className="text-slate-700 text-sm sm:text-base mt-2 font-normal">
            Available options and creative services. Place an order directly or reach out via the contact section below.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {activeServices.map((service, idx) => (
            <motion.article
              key={service.id}
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.35, delay: idx * 0.06 }}
              className="rounded-3xl bg-sky-50/60 border border-sky-200 hover:border-amber-400 p-6 shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-2 mb-3">
                  <h3 className="font-display font-extrabold text-xl text-blue-950">
                    {service.title}
                  </h3>
                </div>

                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-950 text-xs font-extrabold mb-3">
                  <span>{service.priceLabel}</span>
                  {service.currency && (
                    <span className="text-amber-800 font-bold">({service.currency})</span>
                  )}
                </div>

                {service.description && (
                  <p className="text-xs text-slate-700 leading-relaxed mb-4">
                    {service.description}
                  </p>
                )}

                {service.features?.length > 0 && (
                  <ul className="space-y-1.5 mb-4">
                    {service.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2 text-xs text-slate-800">
                        <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="mt-4 pt-4 border-t border-sky-200/80 flex flex-wrap items-center justify-between gap-2">
                {service.deliveryTime ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600">
                    <Clock className="w-3.5 h-3.5 text-blue-600" />
                    <span>{service.deliveryTime}</span>
                  </span>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <a
                    href="#contact"
                    className="inline-flex items-center px-3 py-2 rounded-xl bg-white hover:bg-sky-100 border border-sky-200 text-blue-950 text-xs font-bold transition-colors"
                  >
                    Ask
                  </a>
                  <button
                    type="button"
                    id={`order-service-btn-${service.id}`}
                    onClick={() => setOrderServiceId(service.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    <ShoppingBag className="w-3.5 h-3.5" />
                    <span>Order Now</span>
                  </button>
                </div>
              </div>
            </motion.article>
          ))}
        </div>
      </div>

      <ServiceOrderModal
        isOpen={orderServiceId !== null}
        activeServices={activeServices}
        initialServiceId={orderServiceId}
        onClose={() => setOrderServiceId(null)}
        onServiceMismatch={() => refreshCollection(COLLECTIONS.SERVICES)}
      />
    </section>
  );
};

