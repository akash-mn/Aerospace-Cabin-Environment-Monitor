"""Build the optional browser classifier from independent seeded simulator runs."""
import json
from pathlib import Path
import numpy as np
import sklearn
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import confusion_matrix, f1_score, classification_report

ROOT = Path(__file__).resolve().parents[1]
LABELS = ["Steady pattern", "Coherent warming", "Probe divergence", "Abrupt excursion", "Low dew margin"]
FEATURES = ["rear_change_c_per_min", "rear_split_c", "last_jump_c", "margin_c", "rear_rh"]
def generate(seed, runs_per_class, scale):
    # Each independent run contributes exactly one two-minute trailing window.
    rng = np.random.default_rng(seed)
    data, labels = [], []
    for cls in range(len(LABELS)):
        for _ in range(runs_per_class):
            t = np.arange(0, 121, 2)/60
            baseline = rng.uniform(19.5, 24) + rng.uniform(-.15, .15)*t
            a = baseline + rng.normal(0, .07*scale, len(t))
            b = baseline + rng.normal(0, .07*scale, len(t))
            hum = rng.uniform(22, 58)
            if cls == 1:
                a += (rise := rng.uniform(.18, .85)*t)
                b += rise
            if cls == 2:
                a += rng.uniform(.6, 2.3)*t
            if cls == 3:
                a[-1] += (jump := rng.uniform(1.5, 10))
                b[-1] += jump
            if cls == 4:
                hum = rng.uniform(43, 82)
            rear = (a+b)/2
            alpha = np.log(hum/100)+17.625*max(a[-1],b[-1])/(243.04+max(a[-1],b[-1]))
            wall = rng.uniform(6, 15) if cls == 4 else rng.uniform(16, 25)
            margin = wall-243.04*alpha/(17.625-alpha)
            data.append([(rear[-1]-rear[0])/2, abs(a[-1]-b[-1]), abs(rear[-1]-rear[-2]),margin, hum])
            labels.append(cls)
    return np.asarray(data), np.asarray(labels)
def tree(t, i=0):
    if t.children_left[i] == -1:
        p = t.value[i,0]
        return (p/p.sum()).round(6).tolist()
    return [int(t.feature[i]), round(float(t.threshold[i]),7),tree(t,t.children_left[i]),tree(t,t.children_right[i])]
X,y = generate(2026,250,1)
V,z = generate(7271,100,1.6)
model = RandomForestClassifier(n_estimators=19,max_depth=5,min_samples_leaf=6,random_state=141).fit(X,y)
pred = model.predict(V)
out={'features':FEATURES, 'labels':LABELS, 'trees':[tree(t.tree_) for t in model.estimators_]}
metrics={'scope':'Synthetic patterns only. No measured flight accuracy or component diagnosis.', 'sklearn':sklearn.__version__, 'trainingRuns':len(y), 'testRuns':len(z),'testNoiseMultiplier':1.6,'macroF1':float(f1_score(z,pred,average='macro')), 'labels':LABELS,'confusionMatrix':confusion_matrix(z,pred).tolist(),'report': classification_report(z,pred,output_dict=True)}
(ROOT/'lib/pattern-model.json').write_text(json.dumps(out,separators=(',',':'))+'\n')
(ROOT/'tests/model-metrics.json').write_text(json.dumps(metrics,indent=2)+'\n')
print('Synthetic holdout macro F1',metrics['macroF1'])
